import { currentUser, db, signedAsset } from "../../../../../lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req, { params }) {
  const { book, name } = await params;
  const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(book) || !/^[a-f0-9]{64}\.(png|jpg|webp)$/i.test(name)) {
    return new Response(null, { status: 404, headers });
  }
  const user = await currentUser(req);
  if (!user) return new Response(null, { status: 401, headers });
  const [asset] = await db()`
    select 1 from nr_assets a join nr_books b on b.id = a.book
    where a.book = ${book} and a.name = ${name} and b.owner = ${user.id} and b.state = 'ready'`;
  if (!asset) return new Response(null, { status: 404, headers });
  return new Response(null, { status: 302, headers: { ...headers, Location: await signedAsset(book, name) } });
}