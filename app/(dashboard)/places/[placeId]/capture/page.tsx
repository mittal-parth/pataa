import { PageHeader } from "@/components/dashboard/navigation";
import { CaptureWalk } from "@/components/dashboard/capture-walk";
import { requirePlace } from "@/lib/dashboard";

/** Opens the camera and narration capture screen for an owned Place. */
export default async function CapturePage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  const place = await requirePlace(placeId);
  return (
    <>
      <PageHeader href={`/places/${placeId}`} parent={place.name}>Record a walk</PageHeader>
      <CaptureWalk placeId={placeId} />
    </>
  );
}
