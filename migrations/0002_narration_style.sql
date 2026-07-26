alter table characters
  add column if not exists narration_style text not null default 'italics'
    constraint characters_narration_style_check check (narration_style in ('italics', 'plain'));
