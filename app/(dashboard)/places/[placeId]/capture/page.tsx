import Link from "next/link";
import { CaptureWalk } from "@/components/dashboard/capture-walk";
import { requirePlace } from "@/lib/dashboard";

/** Opens the camera and narration capture screen for an owned Place. */
export default async function CapturePage({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  const place = await requirePlace(placeId);
  return (
    <>
      <Link href={`/places/${placeId}`} className="text-sm underline underline-offset-4">{place.name}</Link>
      <h1 className="mt-3 mb-6 text-2xl font-semibold tracking-tight">Record a walk</h1>
      <CaptureWalk placeId={placeId} />
    </>
  );
}
