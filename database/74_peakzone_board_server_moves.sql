-- SQL74: chỉ Edge Function pz-board-move được bắt đầu ván và ghi nước đi.
-- CHỈ CHẠY SAU KHI đã deploy Edge Function pz-board-move và web mới.
-- Không đổi bảng, không đổi dữ liệu. Nếu chạy lại SQL32 thì phải chạy lại file này.
-- Hoàn tác: GRANT EXECUTE hai hàm dưới đây lại cho anon, authenticated.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) TO service_role;
GRANT SELECT ON public.pz_board_rooms, public.pz_board_games TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
