select f.id,
       array(select l.artist_id from figtracker_importer.figure_artists l where l.figure_id=f.id order by l.artist_id) as "artistIds",
       f.category_id as "categoryId",
       array(select l.character_id from figtracker_importer.figure_characters l where l.figure_id=f.id order by l.character_id) as "characterIds",
       f.classification_id as "classificationId",
       array(select l.company_id from figtracker_importer.figure_companies l where l.figure_id=f.id order by l.company_id) as "companyIds",
       array(select l.material_id from figtracker_importer.figure_materials l where l.figure_id=f.id order by l.material_id) as "materialIds",
       f.origin_id as "originId",
       f.scale_id as "scaleId",
       f.version_id as "versionId",
       f.releases, f.cover_image as "coverImage", f.images, f.stats
from figtracker_importer.figures f
where f.id = 'c1fddfeb-f26c-4634-b8cc-4f1d543276ce'::uuid;
