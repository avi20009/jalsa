import { connection } from "next/server";
import { hasKey } from "@/lib/ytApi";

export async function GET() {
  // Read the key at request time, so adding it later takes effect without a rebuild.
  await connection();
  return Response.json({ search: hasKey() });
}
