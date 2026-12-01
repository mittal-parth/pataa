"""Check the outbound request without placing a real call."""

import asyncio
from datetime import datetime
import json
from types import SimpleNamespace
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, MagicMock, patch

import worker
from hosted import process_job


class OutboundTest(IsolatedAsyncioTestCase):
    async def test_hosted_job_uses_claimed_number_and_records_result(self):
        call_id = "a61db773-92aa-4f2d-8303-892993df1cd4"
        endpoint = "https://pataa.example/api/agent/livekit"
        message = {"Body": json.dumps({"callId": call_id}), "Attributes": {"ApproximateReceiveCount": "1"}}
        dial_by = "2026-12-01T11:30:00+00:00"
        http = MagicMock()
        http.post.return_value.__aenter__.return_value = SimpleNamespace(
            status=200, json=AsyncMock(return_value={
                "driverPhone": "+919876543210", "openingLanguage": "Hindi", "dialBy": dial_by,
            }),
        )
        http.patch.return_value.__aenter__.return_value = SimpleNamespace(status=204)
        run_call = AsyncMock(return_value={"status": "connected", "interaction_id": "interaction", "duration": 20})
        with patch("hosted.run_call", run_call):
            self.assertTrue(await process_job({}, http, endpoint, message))
        run_call.assert_awaited_once_with({}, call_id, "Hindi", "+919876543210", datetime.fromisoformat(dial_by))
        http.patch.assert_called_once_with(endpoint, json={
            "callId": call_id, "status": "connected", "interactionId": "interaction", "durationS": 20,
        }, allow_redirects=False)

    async def test_sip_request_allows_a_ten_minute_call_and_waits_for_pickup(self):
        config = {
            "LIVEKIT_URL": "https://livekit.test",
            "LIVEKIT_API_KEY": "test-key",
            "LIVEKIT_API_SECRET": "fixture-signing-key-at-least-32-characters",
            "SIP_OUTBOUND_TRUNK_ID": "ST_fixture",
            "CIRCUIT_TEST_PHONE": "+12025550102",
            "SARVAM_API_KEY": "fixture-agent-key",
            "SARVAM_ORG_ID": "fixture-org",
            "SARVAM_WORKSPACE_ID": "fixture-workspace",
            "SARVAM_APP_ID": "fixture-agent",
            "SARVAM_APP_VERSION": 3,
        }
        dial = AsyncMock(side_effect=asyncio.TimeoutError)
        livekit = MagicMock()
        livekit.__aenter__.return_value = SimpleNamespace(
            sip=SimpleNamespace(create_sip_participant=dial),
            room=SimpleNamespace(delete_room=AsyncMock()),
        )
        room = SimpleNamespace(
            on=lambda _event: lambda callback: callback,
            connect=AsyncMock(),
            disconnect=AsyncMock(),
            local_participant=SimpleNamespace(publish_track=AsyncMock()),
        )
        agent = SimpleNamespace(start=AsyncMock())
        with (
            patch.object(worker.api, "LiveKitAPI", return_value=livekit),
            patch.object(worker, "isolate_room", AsyncMock()),
            patch.object(worker.rtc, "Room", return_value=room),
            patch.object(worker.rtc, "AudioSource", return_value=SimpleNamespace(aclose=AsyncMock())),
            patch.object(worker.rtc.LocalAudioTrack, "create_audio_track"),
            patch.object(worker, "AsyncSamvaadAgent", return_value=agent),
            self.assertLogs(worker.log, level="WARNING"),
        ):
            result = await worker.run_call(config, "fixture-call", "Hindi", config["CIRCUIT_TEST_PHONE"])

        request = dial.await_args.args[0]
        self.assertEqual(request.sip_trunk_id, config["SIP_OUTBOUND_TRUNK_ID"])
        self.assertEqual(request.sip_call_to, config["CIRCUIT_TEST_PHONE"])
        self.assertEqual(request.max_call_duration.seconds, 600)
        self.assertTrue(request.wait_until_answered)
        self.assertEqual(result["status"], "failed")
        agent.start.assert_not_awaited()
        room.disconnect.assert_awaited_once()
