import { DigestBoard } from "@/components/digest-board";
import { getLatestDigest } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const latest = await getLatestDigest();
  return <DigestBoard digest={latest.digest} newsState={latest.state} mapClientId={process.env.NAVER_MAP_CLIENT_ID ?? ""} />;
}
