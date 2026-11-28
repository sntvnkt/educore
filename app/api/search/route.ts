import { NextResponse } from "next/server";
import { institutionSelect } from "@/lib/db";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const institutions = institutionSelect("ORDER BY i.name COLLATE NOCASE ASC");
  const normalized = query.toLocaleLowerCase("bg-BG");
  const results = query
    ? institutions.filter((item) =>
        [item.name, item.region, item.municipality, item.category]
          .filter(Boolean).some((value) => value!.toLocaleLowerCase("bg-BG").includes(normalized))
      )
    : institutions;
  return NextResponse.json(results);
}
