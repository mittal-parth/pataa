"""Bridge a local Pataa phone test to its published Sarvam guidance agent."""

import asyncio
import base64
from contextlib import AsyncExitStack
from datetime import datetime, timezone
import hmac
import io
import logging
import os
from pathlib import Path
import re
from time import monotonic
from uuid import UUID
import wave

from aiohttp import ClientError, ClientSession, ClientTimeout, web
from dotenv import dotenv_values
from livekit import api, rtc
from pydantic import SecretStr
from sarvam_conv_ai_sdk import AsyncSamvaadAgent, InteractionConfig, InteractionType
from sarvam_conv_ai_sdk.messages.types import AudioEncoding, Role, ServerMsgType, UserIdentifierType
from sarvam_conv_ai_sdk.tool import SarvamToolLanguageName

RATE = 16_000
FRAME_BYTES = RATE * 2 // 50
PHONE_IDENTITY = "pataa-phone"
MAX_CALL_SECONDS = 10 * 60
log = logging.getLogger("pataa.livekit")


def load_settings(hosted=False):
    """Read the local Next.js environment and validate settings before accepting calls."""
    root = Path(__file__).resolve().parents[2]
    config = {}
    if not hosted:
        for name in (".env", ".env.development", ".env.local", ".env.development.local"):
            config.update(dotenv_values(root / name))
    config.update(os.environ)
    required = (
        "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "SIP_OUTBOUND_TRUNK_ID",
        "SARVAM_API_KEY", "SARVAM_ORG_ID", "SARVAM_WORKSPACE_ID", "SARVAM_APP_ID",
        "SARVAM_APP_VERSION",
    )
    required += (
        ("PATAA_BRIDGE_SECRET", "PATAA_BRIDGE_ORIGIN", "PATAA_CALL_QUEUE_URL", "AWS_REGION") if hosted
        else ("SARVAM_TOOL_SECRET", "CIRCUIT_TEST_PHONE")
    )
    missing = [name for name in required if not config.get(name)]
    if missing:
        raise ValueError("Missing settings: " + ", ".join(missing))
    if not config["SIP_OUTBOUND_TRUNK_ID"].startswith("ST_"):
        raise ValueError("SIP_OUTBOUND_TRUNK_ID must identify a stored LiveKit trunk.")
    if not hosted and not re.fullmatch(r"\+[1-9]\d{7,14}", config["CIRCUIT_TEST_PHONE"]):
        raise ValueError("CIRCUIT_TEST_PHONE must be in E.164 format.")
    for name in ("SARVAM_APP_VERSION", "PATAA_DEV_PORT"):
        value = config.get(name) or ("3000" if name == "PATAA_DEV_PORT" else "")
        if not re.fullmatch(r"[1-9][0-9]*", value):
            raise ValueError(f"{name} must be a positive integer.")
        config[name] = int(value)
    return config


def reply_pcm(message):
    """Normalize Sarvam's mono 16-bit audio for the LiveKit track."""
    if message.format != AudioEncoding.LINEAR16:
        raise ValueError("Sarvam returned an unsupported audio format.")
    pcm = base64.b64decode(message.audio_base64, validate=True)
    rate = int(message.sample_rate or RATE)
    if pcm.startswith(b"RIFF"):
        with wave.open(io.BytesIO(pcm)) as wav:
            if wav.getnchannels() != 1 or wav.getsampwidth() != 2:
                raise ValueError("Sarvam reply was not mono 16-bit PCM.")
            rate = wav.getframerate()
            pcm = wav.readframes(wav.getnframes())
    if len(pcm) % 2:
        raise ValueError("Sarvam reply contained an incomplete PCM sample.")
    if pcm and rate != RATE:
        frame = rtc.AudioFrame(pcm, rate, 1, len(pcm) // 2)
        resampler = rtc.AudioResampler(rate, RATE, num_channels=1)
        pcm = b"".join(frame.data.tobytes() for frame in resampler.push(frame) + resampler.flush())
    return pcm


async def isolate_room(livekit, room_name):
    """Keep any auto-dispatched LiveKit agent out of this call's room."""
    for dispatch in await livekit.agent_dispatch.list_dispatch(room_name):
        if not dispatch.agent_name:
            await livekit.agent_dispatch.delete_dispatch(dispatch.id, room_name)
    while True:
        participants = await livekit.room.list_participants(api.ListParticipantsRequest(room=room_name))
        if not any(participant.kind == api.ParticipantInfo.AGENT for participant in participants.participants):
            return
        await asyncio.sleep(0.25)


async def run_call(config, call_id, opening_language, driver_phone, dial_by=None):
    """Dial once, relay both directions after pickup, and report bridge timings."""
    room_name = f"pataa-bridge-{call_id}"
    room = rtc.Room()
    source = rtc.AudioSource(RATE, 1, queue_size_ms=80)
    replies = asyncio.Queue(maxsize=64)
    phone_audio = asyncio.get_running_loop().create_future()
    hung_up = asyncio.Event()
    agent_ended = asyncio.Event()
    audio_failed = asyncio.Event()
    generation = 0
    answered_at = speech_ended_at = user_transcript_at = first_playback_at = interaction_id = None
    caller_frames = reply_frames = 0
    stage = "room setup"
    status = "failed"
    disconnect_reason = None

    @room.on("track_subscribed")
    def track_subscribed(track, _publication, participant):
        if (participant.identity == PHONE_IDENTITY and track.kind == rtc.TrackKind.KIND_AUDIO
                and not phone_audio.done()):
            phone_audio.set_result(track)

    @room.on("participant_disconnected")
    def participant_disconnected(participant):
        nonlocal disconnect_reason
        if participant.identity == PHONE_IDENTITY:
            reason = participant.disconnect_reason
            disconnect_reason = "phone disconnected"
            if reason is not None:
                disconnect_reason += f" ({rtc.DisconnectReason.Name(reason)})"
            hung_up.set()

    @room.on("disconnected")
    def disconnected(reason):
        nonlocal disconnect_reason
        disconnect_reason = f"room disconnected ({rtc.DisconnectReason.Name(reason)})"
        hung_up.set()

    async def on_audio(message):
        if message.audio_base64:
            try:
                pcm = reply_pcm(message)
                if pcm:
                    replies.put_nowait((generation, pcm))
            except (ValueError, wave.Error, EOFError, asyncio.QueueFull):
                audio_failed.set()

    async def on_event(event):
        nonlocal generation, speech_ended_at, user_transcript_at, interaction_id
        if event.type == ServerMsgType.INTERACTION_CONNECTED:
            interaction_id = event.interaction_id
            log.info("%s pickup to Sarvam ready %.0f ms", call_id, (monotonic() - answered_at) * 1000)
        elif event.type == ServerMsgType.USER_SPEECH_END:
            speech_ended_at = monotonic()
        elif event.type == ServerMsgType.USER_INTERRUPT:
            generation += 1
            speech_ended_at = None
            user_transcript_at = None
            while not replies.empty():
                replies.get_nowait()
                replies.task_done()
            source.clear_queue()
            log.info("%s interruption cleared the bridge playback queue", call_id)
        elif event.type == ServerMsgType.INTERACTION_END:
            agent_ended.set()

    async def on_transcript(turn):
        """Time replies when Sarvam reports a transcript but omits its speech-end event."""
        nonlocal user_transcript_at
        if turn.role == Role.USER and turn.content.strip():
            user_transcript_at = monotonic()

    async def play_replies():
        nonlocal first_playback_at, reply_frames, speech_ended_at, user_transcript_at
        while True:
            reply_generation, pcm = await replies.get()
            try:
                for offset in range(0, len(pcm), FRAME_BYTES):
                    if reply_generation != generation:
                        break
                    chunk = pcm[offset:offset + FRAME_BYTES]
                    await source.capture_frame(rtc.AudioFrame(chunk, RATE, 1, len(chunk) // 2))
                    reply_frames += 1
                    now = monotonic()
                    if first_playback_at is None:
                        first_playback_at = now
                        log.info("%s pickup to first LiveKit audio %.0f ms", call_id, (now - answered_at) * 1000)
                    if offset == 0 and reply_generation == generation:
                        if speech_ended_at is not None:
                            log.info("%s Sarvam speech-end event to LiveKit audio %.0f ms",
                                     call_id, (now - speech_ended_at) * 1000)
                        elif user_transcript_at is not None:
                            log.info("%s Sarvam user transcript to LiveKit audio %.0f ms",
                                     call_id, (now - user_transcript_at) * 1000)
                        speech_ended_at = None
                        user_transcript_at = None
            finally:
                replies.task_done()

    async def relay_caller(stream):
        nonlocal caller_frames
        async for event in stream:
            if not agent.is_connected():
                return
            await agent.send_audio(event.frame.data.tobytes())
            caller_frames += 1

    agent = AsyncSamvaadAgent(
        api_key=SecretStr(config["SARVAM_API_KEY"]),
        config=InteractionConfig(
            org_id=config["SARVAM_ORG_ID"], workspace_id=config["SARVAM_WORKSPACE_ID"],
            app_id=config["SARVAM_APP_ID"], version=config["SARVAM_APP_VERSION"],
            user_identifier=call_id, user_identifier_type=UserIdentifierType.CUSTOM,
            interaction_type=InteractionType.CALL, sample_rate=RATE,
            agent_variables={"call_id": call_id}, initial_language_name=opening_language,
        ),
        audio_callback=on_audio, event_callback=on_event, transcript_callback=on_transcript,
    )

    async with AsyncExitStack() as resources:
        resources.push_async_callback(source.aclose)
        livekit = await resources.enter_async_context(api.LiveKitAPI(
            config["LIVEKIT_URL"], config["LIVEKIT_API_KEY"], config["LIVEKIT_API_SECRET"],
        ))

        async def delete_room():
            try:
                await asyncio.wait_for(livekit.room.delete_room(api.DeleteRoomRequest(room=room_name)), 5)
            except Exception as error:
                log.warning("%s room cleanup: %s", call_id, type(error).__name__)

        try:
            token = (api.AccessToken(config["LIVEKIT_API_KEY"], config["LIVEKIT_API_SECRET"])
                     .with_identity("pataa-bridge")
                     .with_grants(api.VideoGrants(room_join=True, room=room_name)).to_jwt())
            resources.push_async_callback(room.disconnect)
            await asyncio.wait_for(room.connect(config["LIVEKIT_URL"], token), 15)
            resources.push_async_callback(delete_room)
            await asyncio.wait_for(isolate_room(livekit, room_name), 10)
            await room.local_participant.publish_track(rtc.LocalAudioTrack.create_audio_track("Sarvam", source))

            stage = "SIP dial"
            if dial_by is not None and datetime.now(timezone.utc) >= dial_by:
                raise TimeoutError("The call request expired before dialling.")
            dialed_at = monotonic()
            await asyncio.wait_for(livekit.sip.create_sip_participant(api.CreateSIPParticipantRequest(
                sip_trunk_id=config["SIP_OUTBOUND_TRUNK_ID"], sip_call_to=driver_phone,
                room_name=room_name, participant_identity=PHONE_IDENTITY, wait_until_answered=True,
                ringing_timeout={"seconds": 30}, max_call_duration={"seconds": MAX_CALL_SECONDS},
            )), 38)
            answered_at = monotonic()
            log.info("%s dial to carrier answer %.0f ms", call_id, (answered_at - dialed_at) * 1000)

            stage = "phone audio subscription"
            track = await asyncio.wait_for(phone_audio, 10)
            if hung_up.is_set():
                raise RuntimeError("Phone hung up before the voice session.")
            stream = rtc.AudioStream.from_track(
                track=track, sample_rate=RATE, num_channels=1, frame_size_ms=20, capacity=100,
            )
            resources.push_async_callback(stream.aclose)
            resources.push_async_callback(agent.stop)

            stage = "Sarvam connection"
            await asyncio.wait_for(agent.start(), 12)
            if not await agent.wait_for_connect(8):
                raise RuntimeError("Voice session did not connect.")

            stage = "audio relay"
            tasks = [asyncio.create_task(work) for work in (
                relay_caller(stream), play_replies(), hung_up.wait(), agent_ended.wait(),
                agent.wait_for_disconnect(), audio_failed.wait(),
            )]
            try:
                remaining = max(0, answered_at + MAX_CALL_SECONDS + 5 - monotonic())
                done, _ = await asyncio.wait(tasks, timeout=remaining, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
                if agent_ended.is_set() and not hung_up.is_set():
                    disconnect_reason = "Sarvam ended the interaction"
                    try:
                        await asyncio.wait_for(replies.join(), 3)
                        await asyncio.wait_for(source.wait_for_playout(), 1)
                    except TimeoutError:
                        pass
                if audio_failed.is_set():
                    log.warning("%s Sarvam audio could not be decoded or queued", call_id)
                elif first_playback_at is not None and (agent_ended.is_set() or hung_up.is_set() or not done):
                    status = "connected"
                    if not done:
                        disconnect_reason = "bridge time limit"
                elif not agent.is_connected():
                    disconnect_reason = "Sarvam socket closed before a call-end event"
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)

        except Exception as error:
            sip_status = str((getattr(error, "metadata", None) or {}).get("sip_status_code", ""))
            if stage == "SIP dial":
                status = {"486": "busy", "600": "busy", "408": "no_answer", "480": "no_answer"}.get(sip_status, "failed")
            log.warning("%s stopped during %s (%s%s)", call_id, stage, type(error).__name__,
                        f", SIP {sip_status}" if sip_status.isdigit() else "")

        duration = round(monotonic() - answered_at) if answered_at is not None else None
        log.info("%s outcome=%s duration_s=%s caller_frames=%d reply_frames=%d end=%s",
                 call_id, status, duration, caller_frames, reply_frames, disconnect_reason or stage)
        return {
            "status": status, "interaction_id": interaction_id, "duration": duration,
            "webhook_config": {"metadata": {"call_id": call_id}},
        }


def make_app(config):
    """Accept one authenticated loopback test at a time and report its outcome to Pataa."""
    secret = f'Bearer {config["SARVAM_TOOL_SECRET"]}'.encode()
    callback = f'http://127.0.0.1:{config["PATAA_DEV_PORT"]}/api/webhooks/sarvam'
    seen = set()
    active = None

    async def complete_call(call_id, opening_language):
        try:
            result = await run_call(config, call_id, opening_language, config["CIRCUIT_TEST_PHONE"])
        except Exception as error:
            log.warning("%s bridge failed (%s)", call_id, type(error).__name__)
            result = {"status": "failed", "interaction_id": None, "webhook_config": {"metadata": {"call_id": call_id}}}
        async with ClientSession(timeout=ClientTimeout(total=4)) as client:
            for attempt in range(3):
                try:
                    async with client.post(callback, json=result, headers={"Authorization": secret.decode()}) as response:
                        if response.status == 204:
                            return
                except (ClientError, OSError, TimeoutError):
                    pass
                await asyncio.sleep(attempt + 1)
        log.warning("%s could not save the outcome to local Call history", call_id)

    async def submit(request):
        nonlocal active
        if not hmac.compare_digest(request.headers.get("Authorization", "").encode(), secret):
            return web.Response(status=401)
        try:
            job = await request.json()
            call_id = str(UUID(job["callId"]))
            opening_language = SarvamToolLanguageName(job["openingLanguage"])
            if job["driverPhone"] != config["CIRCUIT_TEST_PHONE"]:
                raise ValueError("Destination does not match the configured test phone.")
        except (ValueError, TypeError, KeyError, AttributeError):
            return web.Response(status=400)
        if call_id in seen:
            return web.Response(status=202)
        if active is not None and not active.done():
            return web.Response(status=409)
        seen.add(call_id)
        active = asyncio.create_task(complete_call(call_id, opening_language))
        return web.Response(status=202)

    async def finish(_app):
        if active is not None:
            await asyncio.gather(active, return_exceptions=True)

    app = web.Application(client_max_size=4096)
    app.router.add_post("/calls", submit)
    app.on_cleanup.append(finish)
    return app


if __name__ == "__main__":
    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    log.setLevel(logging.INFO)
    # Provider diagnostics can contain signed URLs and fragments of conversations.
    logging.getLogger("sarvam_conv_ai_sdk").setLevel(logging.CRITICAL)
    web.run_app(make_app(load_settings()), host="127.0.0.1", port=8765, access_log=None)
