-- Practice published although the checker still finds a problem after the
-- targeted corrections: the teacher is told in "À suivre".
alter type public.flag_kind add value if not exists 'bad_exercise';
