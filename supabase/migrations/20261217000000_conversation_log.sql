-- メインチャット・通知先グループの会話の記録（ボット自身の返事も含む）
-- 返事をするときに、直前のやり取りを AI に読ませるために使う
create table conversation_log (
  id              bigint generated always as identity primary key,
  line_chat_id    text not null,                 -- グループID（1対1ならユーザーID）
  speaker         text not null check (speaker in ('user', 'bot')),
  sender_id       text,                          -- 人の発言なら LINE のユーザーID
  line_message_id text unique,                   -- Webhook再送時の重複防止（ボットの返事は null）
  text            text not null,
  sent_at         timestamptz not null default now()
);

create index on conversation_log (line_chat_id, sent_at desc);

alter table conversation_log enable row level security;

-- 返事に使うのは直近の会話だけなので、30日より古いものは消す
select cron.schedule('cleanup-conversation-log', '30 18 * * *', $$
  delete from conversation_log where sent_at < now() - interval '30 days';
$$);

grant all on table conversation_log to service_role;
