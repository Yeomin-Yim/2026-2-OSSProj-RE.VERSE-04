-- 업로드 개선(D129, D132): records 버킷 파일 하나당 한도 30MB → 50MB.
-- Supabase 무료 플랜의 전체 파일 한도(50MB)에 맞춘다. 화면 한도는 MAX_UPLOAD_BYTES(50MiB)와 같다.
-- 팀원 인계본의 0016_upload_limit.sql(200MiB)을 번호를 바꾸고 값을 낮춘 것 (0016 은 delete_account 가 씀).
update storage.buckets set file_size_limit = 52428800 where id = 'records';
