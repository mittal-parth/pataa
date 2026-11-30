/** Shows Pataa’s mark while a route waits for its content. */
export default function Loading() {
  return <div className="page-loading" role="status" aria-label="Loading Pataa">
    <div className="loading-signature" aria-hidden="true">
      <img src="/pataa.svg" alt="" width="64" height="64" />
      <span>Pataa</span>
      <i />
    </div>
  </div>;
}
