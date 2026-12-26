-- Issue #219: knowledge search in the language of each article. The stored search vector used the English configuration
-- for every article. The configuration now follows the article's language column ('simple' for a language Postgres has
-- no configuration for). The list is mirrored in src/utils/textSearchConfig.js.
CREATE FUNCTION knowledge_search_config(language text) RETURNS regconfig
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$
    SELECT CASE language
      WHEN 'ca' THEN 'catalan'::regconfig
      WHEN 'da' THEN 'danish'::regconfig
      WHEN 'de' THEN 'german'::regconfig
      WHEN 'el' THEN 'greek'::regconfig
      WHEN 'en' THEN 'english'::regconfig
      WHEN 'es' THEN 'spanish'::regconfig
      WHEN 'fi' THEN 'finnish'::regconfig
      WHEN 'fr' THEN 'french'::regconfig
      WHEN 'hu' THEN 'hungarian'::regconfig
      WHEN 'id' THEN 'indonesian'::regconfig
      WHEN 'it' THEN 'italian'::regconfig
      WHEN 'nl' THEN 'dutch'::regconfig
      WHEN 'no' THEN 'norwegian'::regconfig
      WHEN 'pt' THEN 'portuguese'::regconfig
      WHEN 'ro' THEN 'romanian'::regconfig
      WHEN 'ru' THEN 'russian'::regconfig
      WHEN 'sv' THEN 'swedish'::regconfig
      WHEN 'tr' THEN 'turkish'::regconfig
      ELSE 'simple'::regconfig
    END
  $$;

-- A generated column cannot be changed in place: it is dropped and made again, and Postgres fills it for every row.
ALTER TABLE knowledge_articles DROP COLUMN search_vector;
ALTER TABLE knowledge_articles ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector(knowledge_search_config(language), coalesce(title, '')), 'A') ||
  setweight(to_tsvector(knowledge_search_config(language), coalesce(body, '')), 'B')
) STORED;
CREATE INDEX knowledge_articles_search_vector_idx ON knowledge_articles USING gin (search_vector);

-- The language the customer writes in, as a two-letter code. First from the browser (Accept-Language) when the chat
-- starts, then from what the AI reads in the customer's messages. It picks the language of the holding message.
ALTER TABLE widget_sessions ADD COLUMN visitor_language text CHECK (visitor_language ~ '^[a-z]{2}$');
ALTER TABLE conversations ADD COLUMN language text CHECK (language ~ '^[a-z]{2}$');
