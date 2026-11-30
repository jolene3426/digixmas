/** Sender access to recipient activity has been retired. */
export async function GET() {
  return Response.json({ error: 'endpoint-retired' }, { status: 410, headers: { 'Cache-Control': 'no-store' } });
}
