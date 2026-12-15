/** Retired: the sender's timing is applied when the recipient claims. */
export async function POST() {
  return Response.json({ error: "countdown-selection-retired" }, { status: 410 });
}
