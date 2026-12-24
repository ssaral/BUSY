/**
 * Every name used inside PostgreSQL. This is a staging build, so the names are deliberately random
 * and say nothing about the product. To use real names, change this file before the first
 * migration runs on the new server; nothing else in the code spells a table name out.
 */
export const N = {
  database: "quillmoor",
  schema: "tansyfen",
  /** What the running application may act as. It owns nothing. */
  appRole: "osprey_reed",
  migrations: "moss_ledgerstone",

  organisation: "amber_finch",
  user: "cobalt_heron",
  session: "dune_sparrow",
  member: "ember_lark",
  invite: "fern_plover",
  device: "garnet_wren",

  company: "hazel_kestrel",
  master: "indigo_robin",
  series: "jasper_swift",

  documentHead: "kelp_osprey",
  documentVersion: "lilac_condor",
  ledgerLine: "maple_ibis",
  billLine: "nectar_crane",
  stockMove: "ochre_dove",

  externalId: "pebble_quail",
  request: "quartz_tern",
  audit: "russet_owl",
} as const;
