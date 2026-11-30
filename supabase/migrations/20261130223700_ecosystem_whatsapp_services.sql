insert into public.ujn_services (id, name, welcome)
values
  ('editora', 'Editora', 'Atendimento sobre propostas e publicação de livros e e-books.'),
  ('plagia', 'PlagIA', 'Atendimento sobre conta, análises e relatórios do PlagIA.')
on conflict (id) do nothing;
