import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function DatedDigestPage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();

  redirect('/');
}
