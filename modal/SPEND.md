# Modal spend ledger

Estimates = billed seconds x list price (GPU L40S $1.99/h, CPU $0.0473/core/h + $0.008/GiB/h), booked per asset by the cloud orchestrator.
Authoritative: `modal billing report --for today`. Not included: image builds, Volume storage (free tier), pipeline-dev runs before the ledger existed (see Dev log).

| asset | concept | matte | mesh | finish | total $ |
|---|---|---|---|---|---|
| birch_tree_eyed | 0.012 | 0.006 | 0.090 | 0.004 | 0.112 |
| brass_revolver | 0.000 | 0.000 | 0.053 | 0.004 | 0.057 |
| chalk_boulder | 0.035 | 0.015 | 0.237 | 0.009 | 0.296 |
| chalk_cliff_slab | 0.013 | 0.003 | 0.054 | 0.004 | 0.073 |
| chalk_giant_skull | 0.013 | 0.000 | 0.071 | 0.005 | 0.089 |
| decal_sun_giant_hillfigure | 0.049 | 0.000 | 0.000 | 0.003 | 0.052 |
| expedition_tent | 0.013 | 0.000 | 0.055 | 0.004 | 0.071 |
| fallen_birch_log | 0.030 | 0.011 | 0.052 | 0.004 | 0.096 |
| field_camera | 0.013 | 0.000 | 0.060 | 0.004 | 0.077 |
| giant_ribcage_arches | 0.013 | 0.000 | 0.059 | 0.004 | 0.076 |
| glarekin | 0.019 | 0.000 | 0.052 | 0.004 | 0.076 |
| hollow_saint | 0.019 | 0.000 | 0.054 | 0.000 | 0.073 |
| hollow_saint_rig | 0.013 | 0.007 | 0.000 | 0.000 | 0.020 |
| king_in_yellow | 0.022 | 0.000 | 0.059 | 0.000 | 0.082 |
| king_in_yellow_rig | 0.014 | 0.007 | 0.000 | 0.000 | 0.020 |
| king_in_yellow_staff | 0.013 | 0.005 | 0.000 | 0.000 | 0.018 |
| noonwife | 0.021 | 0.000 | 0.059 | 0.005 | 0.086 |
| noonwife_rig | 0.014 | 0.007 | 0.000 | 0.000 | 0.021 |
| noonwife_scythe | 0.013 | 0.005 | 0.000 | 0.000 | 0.018 |
| pallid_mask | 0.028 | 0.001 | 0.127 | 0.004 | 0.159 |
| play_script_book | 0.013 | 0.004 | 0.066 | 0.003 | 0.085 |
| ref_test | 0.000 | 0.002 | 0.095 | 0.004 | 0.100 |
| rune_carbine | 0.000 | 0.000 | 0.050 | 0.004 | 0.054 |
| shade_grenade | 0.042 | 0.000 | 0.230 | 0.010 | 0.282 |
| sky_cirrus_atlas | 0.019 | 0.000 | 0.000 | 0.001 | 0.020 |
| sky_cumulus_sprites | 0.019 | 0.000 | 0.000 | 0.001 | 0.020 |
| steppe_wildflowers | 0.029 | 0.013 | 0.055 | 0.004 | 0.101 |
| stone_cairn_marker | 0.013 | 0.004 | 0.059 | 0.004 | 0.080 |
| sundial_monolith | 0.000 | 0.000 | 0.051 | 0.004 | 0.055 |
| sundial_monolith_fallen | 0.013 | 0.000 | 0.069 | 0.004 | 0.086 |
| survey_tripod_theodolite | 0.012 | 0.000 | 0.048 | 0.003 | 0.064 |
| surveyor_hat | 0.014 | 0.005 | 0.067 | 0.004 | 0.090 |
| surveyor_hero | 0.075 | 0.017 | 0.105 | 0.030 | 0.227 |
| surveyor_hero_rig | 0.043 | 0.013 | 0.058 | 0.004 | 0.119 |
| surveyor_map_tube | 0.014 | 0.007 | 0.051 | 0.004 | 0.076 |
| surveyor_satchel | 0.014 | 0.005 | 0.062 | 0.004 | 0.086 |
| tex_birch_bark | 0.004 | 0.000 | 0.000 | 0.001 | 0.005 |
| tex_carved_stone_glyphs | 0.019 | 0.000 | 0.000 | 0.001 | 0.019 |
| tex_chalk | 0.022 | 0.000 | 0.000 | 0.001 | 0.023 |
| tex_forest_floor | 0.004 | 0.000 | 0.000 | 0.001 | 0.005 |
| tex_steppe_ground | 0.027 | 0.000 | 0.000 | 0.001 | 0.028 |
| umbral_lantern | 0.016 | 0.000 | 0.055 | 0.004 | 0.075 |
| wheat_clump | 0.026 | 0.011 | 0.086 | 0.004 | 0.128 |
| yellow_sign_stone | 0.013 | 0.000 | 0.066 | 0.004 | 0.083 |

**Ledger total: $3.48**  (project ceiling $20; account ~$22)

## Dev log (pre-ledger spend, estimated)
- Weight prefetch (CPU 4c, ~9 min): ~$0.01
- Image builds (CPU) and a few failed build attempts: not metered by function-time; verify with `modal billing report`.
DEV_TOTAL_USD=0.09
- `modal billing report --for today` at wrap-up: noontide-assets apps total about $0.09 (prefetch + image builds). No GPU time spent yet.
