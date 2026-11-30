import { getSession } from "@/lib/server/auth";
import { fileBytes } from "@/lib/server/projects/files";

/**
 * 기록의 원본 파일을 우리 주소로 내려준다 (D061).
 * 서명 주소(1분짜리 Storage 링크) 대신 쓰는 이유: 화면 안(iframe)에 PDF 를 띄울 때 만료·다른 출처 문제가 없고 `#page=N` 이 동작한다.
 * 권한은 로그인한 사용자의 DB 클라이언트(RLS)가 그대로 지킨다: 남의 기록이면 '없음'.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { supabase, userId } = await getSession();
  if (!userId) return new Response("로그인이 필요해요.", { status: 401 });
  const { id } = await params;
  try {
    const { blob, mime, ext } = await fileBytes(supabase, id);
    return new Response(blob, {
      headers: {
        "content-type": mime,
        // 브라우저 안에서 열기. 내려받기 이름은 Storage 가 한글 이름을 못 받아 file.확장자
        "content-disposition": `inline; filename="file.${ext}"`,
        "cache-control": "private, max-age=300",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "파일을 열지 못했어요.", { status: 404 });
  }
}
