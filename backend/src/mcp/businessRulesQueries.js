// The shared query layer of the Zenvyro MCP server (docs/mcp/README.md). The stdio and the HTTP entry points
// both go through it. It reads only businesses and business_config_versions, and takes the database as an
// argument (anything with query(text, values)), so it never opens a connection of its own.

export const MAXIMUM_BUSINESSES_PER_CALL = 5

// ILIKE treats % and _ as wildcards. A business name that contains them must match literally.
function escapeLikePattern(text) {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`)
}

function toEnabledRules(snapshot) {
  const rules = Array.isArray(snapshot?.rules) ? snapshot.rules : []
  return rules
    .filter((rule) => rule.isEnabled === true)
    .map((rule) => ({ title: rule.title, description: rule.description, severity: rule.severity }))
}

// Finds businesses whose name contains `name` (partial, case-insensitive) and returns at most five, each with
// its business fields and its enabled rules. Rules come from the active config snapshot, so they are exactly
// what Zenvyro's AI enforces. A business with no active config version has zero rules.
export async function findBusinessesByName(database, name) {
  const searchText = name.trim()
  if (searchText === '') {
    return { businesses: [], extraMatchCount: 0 }
  }

  const result = await database.query(
    `SELECT businesses.name,
            businesses.slug,
            businesses.created_at,
            business_config_versions.version_number,
            business_config_versions.snapshot,
            count(*) OVER () AS total_matches
       FROM businesses
       LEFT JOIN business_config_versions
         ON business_config_versions.business_id = businesses.id
        AND business_config_versions.id = businesses.active_config_version_id
      WHERE businesses.name ILIKE $1
        AND businesses.deletion_due_at IS NULL
      ORDER BY (lower(businesses.name) = lower($2)) DESC, businesses.name, businesses.created_at, businesses.slug
      LIMIT $3`,
    [`%${escapeLikePattern(searchText)}%`, searchText, MAXIMUM_BUSINESSES_PER_CALL],
  )

  const businesses = result.rows.map((row) => {
    const rules = toEnabledRules(row.snapshot)
    return {
      name: row.name,
      slug: row.slug,
      signedUpAt: row.created_at,
      configVersion: row.version_number ?? null,
      enabledRuleCount: rules.length,
      rules,
    }
  })
  const totalMatches = result.rows.length > 0 ? Number(result.rows[0].total_matches) : 0
  return { businesses, extraMatchCount: Math.max(0, totalMatches - businesses.length) }
}
