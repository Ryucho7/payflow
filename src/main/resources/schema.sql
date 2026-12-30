-- 하나의 분개에는 금액이 같은 출금 계정과 입금 계정이 한 쌍으로 존재한다.
create table if not exists journal(
 owner text not null, id uuid not null, seq bigserial unique,
 kind text not null check(kind in ('TOPUP','SEND','PAY','REFUND')),
 amount int not null check(amount between 1 and 100000),
 src text not null, dst text not null, original uuid, at timestamptz not null default clock_timestamp(),
 primary key(owner,id), foreign key(owner,original) references journal(owner,id),
 check(src<>dst), check((kind='REFUND')=(original is not null))
);
-- 정정은 반대 방향의 새 이벤트로만 기록한다.
create or replace function immutable() returns trigger language plpgsql as 'begin raise exception ''append only''; end;';
create or replace trigger protect_journal before update or delete on journal for each row execute function immutable();
create or replace view entries as
 select owner,id,seq,at,src account,-amount delta from journal
 union all select owner,id,seq,at,dst,amount from journal;
-- 조회용 잔액은 원장에서 다시 만들 수 있다.
create table if not exists balances(owner text, account text, points bigint not null,primary key(owner,account));
create table if not exists audit(owner text, id uuid, reason text, at timestamptz default now());
