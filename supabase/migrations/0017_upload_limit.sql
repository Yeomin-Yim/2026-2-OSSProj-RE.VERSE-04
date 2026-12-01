-- 업로드 개선(D128): records 버킷 파일당 한도 30MB → 200MiB.
-- 150MiB 학생 작업물을 여유 있게 받기 위함. 팀원 인계본의 0016_upload_limit.sql 을
-- 번호만 바꾼 것(0016 은 이미 delete_account 가 씀).
-- 주의: Supabase 프로젝트 전체 Storage 한도(Global file size limit)도 200MiB 이상이어야 한다.
--       무료 플랜은 전체 상한이 50MB 라 이 값만 올려서는 50MB 넘는 파일이 들어가지 않는다.
update storage.buckets set file_size_limit = 209715200 where id = 'records';
