create table canvases (
  id text primary key,
  name text not null,
  doc jsonb not null,
  version integer not null default 1,
  public boolean not null default false,
  landing boolean not null default false,
  updated_at timestamptz not null default now()
);
