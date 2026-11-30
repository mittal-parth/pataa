import { PageHeader } from "@/components/dashboard/navigation";
import { PlaceForm } from "@/components/dashboard/place-form";
import { savePlace } from "../../actions";

/** Opens the form for adding a Place. */
export default function NewPlace() {
  return (
    <>
      <PageHeader href="/" parent="Places">Add a place</PageHeader>
      <PlaceForm action={savePlace.bind(null, null)} />
    </>
  );
}
