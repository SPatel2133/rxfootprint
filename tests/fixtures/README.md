# Offline evidence excerpts

Retrieved on 2026-12-25. Each XML file keeps the DailyMed SETID and version, the establishment operations (including sibling product references), and selected product identity fields. Unrelated label sections were removed. Retrieve an original using the root `setId` at `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{set_id}.xml`. The generated label records contain original document hashes. The DECRS JSON contains only the establishment DUNS and FEI pairs used by these cases.

EPA excerpts retain the reporting rows containing violations or action-level exceedances and selected fields. They come from `https://echodata.epa.gov/echo/eff_rest_services.get_effluent_chart?p_id={permit}&output=JSON` for NY0258636 and NC0001589. Full row counts are calculated from the complete cached responses during publication.
