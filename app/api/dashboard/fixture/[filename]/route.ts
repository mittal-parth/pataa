import { readFile } from "node:fs/promises";
import path from "node:path";
import { getOwnerId } from "@/lib/auth";
import { walkFixture } from "@/lib/store/fixture";

/** Serves only the public-source sample photos that appear in the fixture. */
export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  if (!(await getOwnerId())) return new Response(null, { status: 401 });
  const { filename } = await params;
  const fixturePath = `frames/${filename}`;
  if (!walkFixture.routes[0].waypoints.some(({ photoPath }) => photoPath === fixturePath)) {
    return new Response(null, { status: 404 });
  }
  const photo = await readFile(path.join(process.cwd(), "fixtures/walk-01/frames", filename));
  return new Response(new Uint8Array(photo), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } });
}
