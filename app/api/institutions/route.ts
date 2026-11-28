import { NextResponse } from "next/server";
import { institutionSelect } from "@/lib/db";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const region = searchParams.get("region");
  const category = searchParams.get("category");
  const conditions: string[] = [];
  const params: string[] = [];
  if (region) { conditions.push("r.slug = ?"); params.push(region); }
  if (category) { conditions.push("c.slug = ?"); params.push(category); }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  return NextResponse.json(institutionSelect(`${where} ORDER BY i.name COLLATE NOCASE ASC`, params));
}
