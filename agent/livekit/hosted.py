"""Receive outbound jobs from SQS and run the LiveKit bridge on AWS."""

import asyncio
from datetime import datetime
import json
import logging
import re
import signal
from urllib.parse import urlsplit
from uuid import UUID

import boto3
from aiohttp import ClientError, ClientSession, ClientTimeout
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError as AWSClientError
from sarvam_conv_ai_sdk.tool import SarvamToolLanguageName

from worker import load_settings, log, run_call


async def process_job(config, web, endpoint, message):
    """Claim once, dial the saved Driver number, and acknowledge only after completion."""
    try:
        call_id = str(UUID(json.loads(message["Body"])["callId"]))
        redelivered = int(message["Attributes"]["ApproximateReceiveCount"]) > 1
    except (ValueError, TypeError, KeyError, AttributeError):
        log.warning("Discarding an invalid outbound queue message")
        return True

    async with web.post(endpoint, json={"callId": call_id, "redelivered": redelivered}, allow_redirects=False) as response:
        if response.status == 204:
            return True
        if response.status != 200:
            log.warning("%s claim returned HTTP %d", call_id, response.status)
            return False
        try:
            job = await response.json()
        except (ClientError, ValueError):
            log.warning("%s claim response was invalid", call_id)
            return False

    try:
        phone = job["driverPhone"]
        if not re.fullmatch(r"\+[1-9]\d{7,14}", phone):
            raise ValueError("Invalid driver number.")
        language = SarvamToolLanguageName(job["openingLanguage"])
        dial_by = datetime.fromisoformat(job["dialBy"])
        result = await run_call(config, call_id, language, phone, dial_by)
    except Exception as error:
        log.warning("%s hosted bridge failed (%s)", call_id, type(error).__name__)
        result = {"status": "failed", "interaction_id": None}
    completion = {
        "callId": call_id, "status": result["status"],
        "interactionId": result["interaction_id"], "durationS": result.get("duration"),
    }
    for attempt in range(3):
        try:
            async with web.patch(endpoint, json=completion, allow_redirects=False) as response:
                if response.status == 204:
                    return True
                log.warning("%s completion returned HTTP %d", call_id, response.status)
        except (ClientError, TimeoutError):
            log.warning("%s completion request failed", call_id)
        await asyncio.sleep(attempt + 1)
    return False


async def serve(config):
    """Long-poll SQS with a single consumer and finish active calls on shutdown."""
    origin = urlsplit(config["PATAA_BRIDGE_ORIGIN"])
    if origin.scheme != "https" or not origin.hostname or origin.username or origin.path not in ("", "/") or origin.query or origin.fragment:
        raise ValueError("PATAA_BRIDGE_ORIGIN must be an HTTPS app origin.")
    if len(config["PATAA_BRIDGE_SECRET"]) < 32:
        raise ValueError("PATAA_BRIDGE_SECRET must be at least 32 characters.")
    endpoint = f"{origin.scheme}://{origin.netloc}/api/agent/livekit"
    queue = config["PATAA_CALL_QUEUE_URL"]
    sqs = boto3.client("sqs", region_name=config["AWS_REGION"],
                       config=Config(connect_timeout=5, read_timeout=25, retries={"mode": "standard", "total_max_attempts": 2}))
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)
    headers = {"Authorization": f'Bearer {config["PATAA_BRIDGE_SECRET"]}'}

    async with ClientSession(timeout=ClientTimeout(total=8), headers=headers) as web:
        share = config.get("PATAA_VERCEL_PREVIEW_SHARE")
        if share:
            async with web.get(f"{origin.scheme}://{origin.netloc}/", params={"_vercel_share": share},
                               allow_redirects=False) as response:
                if "_vercel_jwt" not in response.cookies:
                    raise RuntimeError("Vercel did not grant access to the protected preview.")
        log.info("Pataa outbound worker listening for call jobs")
        while not stop.is_set():
            try:
                response = await asyncio.to_thread(
                    sqs.receive_message, QueueUrl=queue, MaxNumberOfMessages=1, WaitTimeSeconds=20,
                    VisibilityTimeout=900, MessageSystemAttributeNames=["ApproximateReceiveCount"],
                )
                for message in response.get("Messages", []):
                    if await process_job(config, web, endpoint, message):
                        await asyncio.to_thread(sqs.delete_message, QueueUrl=queue, ReceiptHandle=message["ReceiptHandle"])
            except (BotoCoreError, AWSClientError, ClientError, TimeoutError) as error:
                log.warning("Outbound queue or job API unavailable (%s); retrying", type(error).__name__)
                await asyncio.sleep(3)


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    log.setLevel(logging.INFO)
    logging.getLogger("sarvam_conv_ai_sdk").setLevel(logging.CRITICAL)
    asyncio.run(serve(load_settings(hosted=True)))
