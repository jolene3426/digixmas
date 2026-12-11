export function GET(request: Request) {
  const country = request.headers.get('x-vercel-ip-country');
  return Response.json({ language: country?.toUpperCase() === 'TW' ? 'zh' : 'en' }, { headers: { 'Cache-Control': 'no-store' } });
}
