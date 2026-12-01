import { NextResponse } from "next/server";
import { authLocation } from "./auth";

export const json = (data: any, status = 200) => NextResponse.json(data, { status });

/** Reads {loc, k} from the JSON body (POST) or query string (GET) and checks the key. */
export async function requireLocation(req: Request, body?: any) {
  const url = new URL(req.url);
  const loc = body?.loc ?? url.searchParams.get("loc");
  const k = body?.k ?? url.searchParams.get("k");
  return authLocation(loc, k);
}

export const walletUrl = (loc: string, k: string, extra = "") =>
  `${process.env.APP_URL}/wallet?loc=${encodeURIComponent(loc)}&k=${encodeURIComponent(k)}${extra}`;
