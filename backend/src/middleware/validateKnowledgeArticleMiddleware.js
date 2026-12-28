import { ValidationError } from '../shared/errors.js'
import { readQueryText } from '../utils/inputValidation.js'
import { readPageLimit } from '../utils/paginationCursor.js'
import {
  ARTICLE_TITLE_MAXIMUM_LENGTH,
  ARTICLE_BODY_MAXIMUM_LENGTH,
  ARTICLE_TAGS_MAXIMUM_COUNT,
  ARTICLE_TAG_MAXIMUM_LENGTH,
  ARTICLE_LANGUAGE_PATTERN,
  DEFAULT_ARTICLE_LANGUAGE,
  ARTICLE_SEARCH_MAXIMUM_LENGTH,
} from '../utils/knowledgeArticleValues.js'

function isTextWithLength(value, maximumLength) {
  return typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= maximumLength
}

// Returns the error message of the first bad field that is present, or null. Absent fields are skipped.
function findArticleFieldError(body) {
  if (body.title !== undefined && !isTextWithLength(body.title, ARTICLE_TITLE_MAXIMUM_LENGTH)) {
    return `title must be 1 to ${ARTICLE_TITLE_MAXIMUM_LENGTH} characters.`
  }
  if (body.body !== undefined && !isTextWithLength(body.body, ARTICLE_BODY_MAXIMUM_LENGTH)) {
    return `body must be 1 to ${ARTICLE_BODY_MAXIMUM_LENGTH} characters.`
  }
  if (body.tags !== undefined) {
    const isValid =
      Array.isArray(body.tags) &&
      body.tags.length <= ARTICLE_TAGS_MAXIMUM_COUNT &&
      body.tags.every((tag) => isTextWithLength(tag, ARTICLE_TAG_MAXIMUM_LENGTH))
    if (!isValid) {
      return `tags must be a list of up to ${ARTICLE_TAGS_MAXIMUM_COUNT} texts of 1 to ${ARTICLE_TAG_MAXIMUM_LENGTH} characters.`
    }
  }
  if (body.language !== undefined && !(typeof body.language === 'string' && ARTICLE_LANGUAGE_PATTERN.test(body.language))) {
    return 'language must be a two-letter lowercase code such as en, es or ca.'
  }
  if (body.isPublic !== undefined && typeof body.isPublic !== 'boolean') {
    return 'isPublic must be true or false.'
  }
  return null
}

function readBody(request) {
  return request.body !== null && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {}
}

function uniqueTrimmedTags(tags) {
  return [...new Set(tags.map((tag) => tag.trim()))]
}

// Body: { title, body, tags?, language?, isPublic? }
export function validateCreateKnowledgeArticleMiddleware(request, _response, nextFunction) {
  const body = readBody(request)
  if (body.title === undefined || body.body === undefined) {
    return nextFunction(new ValidationError('title and body are required.'))
  }
  const fieldError = findArticleFieldError(body)
  if (fieldError) {
    return nextFunction(new ValidationError(fieldError))
  }
  request.validatedBody = {
    title: body.title.trim(),
    body: body.body.trim(),
    tags: uniqueTrimmedTags(body.tags ?? []),
    language: body.language ?? DEFAULT_ARTICLE_LANGUAGE,
    isPublic: body.isPublic ?? false,
  }
  return nextFunction()
}

// Body: any of { title, body, tags, language, isPublic }, at least one.
export function validateUpdateKnowledgeArticleMiddleware(request, _response, nextFunction) {
  const body = readBody(request)
  const fieldError = findArticleFieldError(body)
  if (fieldError) {
    return nextFunction(new ValidationError(fieldError))
  }
  const changes = {}
  if (body.title !== undefined) changes.title = body.title.trim()
  if (body.body !== undefined) changes.body = body.body.trim()
  if (body.tags !== undefined) changes.tags = uniqueTrimmedTags(body.tags)
  if (body.language !== undefined) changes.language = body.language
  if (body.isPublic !== undefined) changes.isPublic = body.isPublic
  if (Object.keys(changes).length === 0) {
    return nextFunction(new ValidationError('Send at least one of: title, body, tags, language, isPublic.'))
  }
  request.validatedBody = changes
  return nextFunction()
}

// Query: ?q=search text&limit=. Reads into request.validatedQuery.
export function validateListKnowledgeArticlesMiddleware(request, _response, nextFunction) {
  try {
    const searchText = readQueryText(request.query, 'q')
    const limitText = readQueryText(request.query, 'limit')
    if (searchText === null || limitText === null) {
      return nextFunction(new ValidationError('Each query parameter may appear only once.'))
    }
    if (searchText !== undefined && searchText.length > ARTICLE_SEARCH_MAXIMUM_LENGTH) {
      return nextFunction(new ValidationError(`q must be at most ${ARTICLE_SEARCH_MAXIMUM_LENGTH} characters.`))
    }
    request.validatedQuery = { searchText: searchText || null, limit: readPageLimit(limitText) }
    return nextFunction()
  } catch (error) {
    return nextFunction(error)
  }
}
