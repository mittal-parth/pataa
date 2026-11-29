# Walk 01 · Diamond District, Bengaluru

The outdoor Route follows the [Airport Road sidewalk](https://www.openstreetmap.org/way/1319846969) from the west driveway to the [Gate 2 driveway](https://www.openstreetmap.org/way/1316342347) and [Gate 2](https://www.openstreetmap.org/node/12183702212). The indoor steps are fictional and illustrate a lobby, a lift and a floor landing. The Place pin marks Gate 2.

[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) supplied the path and mapped businesses in `source.json`. Business names reflect the map data and may differ from what is there today. The [frame credits](frame-credits.json) identify each Mapillary contributor and link to their original photos. The photos are shared under [Mapillary’s CC-BY-SA license](https://help.mapillary.com/hc/en-us/articles/115001770409-CC-BY-SA-license-for-open-data).

`route.json` is the ready Route. `capture.json` describes the mock capture timeline and stores paths relative to this directory. Camera coordinates and headings come from Mapillary, while Waypoint coordinates follow OpenStreetMap.

Run `pnpm build:fixture` to rebuild the domain records from the curated source. Run `pnpm build:fixture --photos --narration` to refresh the media as well. The flags can be used independently. Use a Mapillary client Access Token with READ enabled and a Sarvam Model API key accepted by the Bulbul endpoint.

The local agent evals load this fixture using Guidance call ID `5dc53286-f594-4240-8651-ffe3235d1d67`. For a real callback test, open the sample Place in the development dashboard and create a fresh test call. Send the call ID in the request body and use `SARVAM_TOOL_SECRET` as the bearer credential. The deployed callbacks read the Guidance call from Supabase and accept calls up to one hour old. Set `SARVAM_MODEL_API_KEY` to enable model-backed locating. Run `pnpm eval:locate` to check the written Driver descriptions and `pnpm eval:draft` to send the fixture narration and frames through the drafting providers.
