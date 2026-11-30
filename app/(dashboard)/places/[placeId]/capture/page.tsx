import { CaptureWalk } from "@/components/dashboard/capture-walk";
import { requirePlace } from "@/lib/dashboard";

/** Opens the camera and narration capture screen for an owned Place. */
export default async function CapturePage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  const place = await requirePlace(placeId);
  return <CaptureWalk placeId={placeId} placeName={place.name} />;
}
