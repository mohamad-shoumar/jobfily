-- Where a board is hosted. Lever boards in the EU answer only on api.eu.lever.co, so the
-- daily fetch picks the host from this. The list equals BOARD_REGIONS in
-- modules/catalog/domain/taxonomy.ts.
alter table boards
  add column region text not null default 'global'
    constraint boards_region_check check (region in ('global', 'eu'));
