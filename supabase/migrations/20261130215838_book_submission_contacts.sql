create table public.ujn_book_submission_contacts (
  protocol uuid primary key,
  received_at timestamptz not null,
  author_name text not null check (char_length(btrim(author_name)) between 1 and 150),
  book_title text not null check (char_length(btrim(book_title)) between 1 and 250),
  whatsapp text not null check (
    whatsapp ~ '^[+][1-9][0-9]{7,14}$'
    and (whatsapp not like '+55%' or whatsapp ~ '^[+]55[1-9][0-9]{9,10}$')
  )
);

alter table public.ujn_book_submission_contacts enable row level security;
revoke all on table public.ujn_book_submission_contacts from public, anon, authenticated, service_role;
grant select on table public.ujn_book_submission_contacts to authenticated;
grant select, insert on table public.ujn_book_submission_contacts to service_role;

create policy "Superadmins can read book submission contacts"
  on public.ujn_book_submission_contacts for select to authenticated
  using ((select public.academy_is_super_admin()));

create index on public.ujn_book_submission_contacts (received_at desc, protocol desc);
create index on public.ujn_book_submission_contacts (whatsapp, received_at desc, protocol desc);
