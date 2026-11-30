create table public.ujn_book_submission_intake_key (
  singleton boolean primary key default true check (singleton),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$')
);

alter table public.ujn_book_submission_intake_key enable row level security;
revoke all on table public.ujn_book_submission_intake_key from public, anon, authenticated, service_role;
grant select on table public.ujn_book_submission_intake_key to service_role;
