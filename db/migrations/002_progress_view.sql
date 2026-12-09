-- 收件人只能看到自己那一天與之前的內容，寄件人只能預覽到 completed 為止的公開欄位。
-- 私人內容（text / media_url）一律不進營運進度表；先建給觀測用的 view。
create or replace view digixmas.progress as
select
  g.gift_code,
  g.sender_email,
  g.sender_name,
  g.recipient_name,
  g.recipient_email,
  g.bound_date,
  g.completed_at,
  g.created_at,
  g.sender_country,
  g.recipient_country,
  s.timezone,
  s.email_consent,
  s.consent_at,
  s.revoked_at,
  d1.type  as day1_type,  d1.style  as day1_style,  o1.opened_date as day1_opened, o1.from_email as day1_from_email, d1.hung_date as day1_hung,
  d2.type  as day2_type,  d2.style  as day2_style,  o2.opened_date as day2_opened, o2.from_email as day2_from_email, d2.hung_date as day2_hung,
  d3.type  as day3_type,  d3.style  as day3_style,  o3.opened_date as day3_opened, o3.from_email as day3_from_email, d3.hung_date as day3_hung,
  d4.type  as day4_type,  d4.style  as day4_style,  o4.opened_date as day4_opened, o4.from_email as day4_from_email, d4.hung_date as day4_hung,
  d5.type  as day5_type,  d5.style  as day5_style,  o5.opened_date as day5_opened, o5.from_email as day5_from_email, d5.hung_date as day5_hung,
  d6.type  as day6_type,  d6.style  as day6_style,  o6.opened_date as day6_opened, o6.from_email as day6_from_email, d6.hung_date as day6_hung,
  d7.type  as day7_type,  d7.style  as day7_style,  o7.opened_date as day7_opened, o7.from_email as day7_from_email, d7.hung_date as day7_hung
from digixmas.gifts g
left join digixmas.recipient_settings s on s.gift_code = g.gift_code
left join digixmas.gift_days d1 on d1.gift_code = g.gift_code and d1.day = 1
left join digixmas.gift_days d2 on d2.gift_code = g.gift_code and d2.day = 2
left join digixmas.gift_days d3 on d3.gift_code = g.gift_code and d3.day = 3
left join digixmas.gift_days d4 on d4.gift_code = g.gift_code and d4.day = 4
left join digixmas.gift_days d5 on d5.gift_code = g.gift_code and d5.day = 5
left join digixmas.gift_days d6 on d6.gift_code = g.gift_code and d6.day = 6
left join digixmas.gift_days d7 on d7.gift_code = g.gift_code and d7.day = 7
left join digixmas.opens o1 on o1.gift_code = g.gift_code and o1.day = 1
left join digixmas.opens o2 on o2.gift_code = g.gift_code and o2.day = 2
left join digixmas.opens o3 on o3.gift_code = g.gift_code and o3.day = 3
left join digixmas.opens o4 on o4.gift_code = g.gift_code and o4.day = 4
left join digixmas.opens o5 on o5.gift_code = g.gift_code and o5.day = 5
left join digixmas.opens o6 on o6.gift_code = g.gift_code and o6.day = 6
left join digixmas.opens o7 on o7.gift_code = g.gift_code and o7.day = 7;
