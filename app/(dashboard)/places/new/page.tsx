import Link from "next/link";
import { PlaceForm } from "@/components/dashboard/place-form";
import { savePlace } from "../../actions";

/** Opens the form for adding a Place. */
export default function NewPlace() {
  return (
    <>
      <Link href="/" className="text-sm underline underline-offset-4">Places</Link>
      <h1 className="mt-3 mb-6 text-2xl font-semibold tracking-tight">Add a place</h1>
      <PlaceForm action={savePlace.bind(null, null)} />
    </>
  );
}
