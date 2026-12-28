import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { getHelpArticle, listHelpArticles } from '../../../api/widgetApi.js'
import { Spinner } from '../../ui/Spinner'
import { TextInput } from '../../ui/TextInput'
import styles from './HelpCenter.module.css'

const SEARCH_DELAY_MILLISECONDS = 300

function HelpArticle({ article, onBack }) {
  const { t } = useTranslation()
  const headingReference = useRef(null)
  // The list is gone, so the keyboard and the screen reader continue at the article.
  useEffect(() => headingReference.current?.focus(), [])
  return (
    <article className={styles.article}>
      <button type="button" className={styles.backButton} onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
        {t('widget.help.back')}
      </button>
      <h2 ref={headingReference} tabIndex={-1} className={styles.articleTitle}>
        {article.title}
      </h2>
      <p className={styles.articleBody}>{article.body}</p>
    </article>
  )
}

// The help tab of the chat (#228): the public articles of the business, with a search. Works before a chat starts.
export function HelpCenter({ widgetKey }) {
  const { t } = useTranslation()
  const [searchText, setSearchText] = useState('')
  const [listState, setListState] = useState({ articles: [], isLoading: true, errorMessage: '' })
  const [openArticle, setOpenArticle] = useState(null)
  const isSearching = searchText.trim().length > 0

  useEffect(() => {
    let isCancelled = false
    const timeoutId = setTimeout(
      () =>
        listHelpArticles(widgetKey, searchText).then(
          ({ articles }) => !isCancelled && setListState({ articles, isLoading: false, errorMessage: '' }),
          (error) => !isCancelled && setListState({ articles: [], isLoading: false, errorMessage: error.message }),
        ),
      searchText ? SEARCH_DELAY_MILLISECONDS : 0,
    )
    return () => {
      isCancelled = true
      clearTimeout(timeoutId)
    }
  }, [widgetKey, searchText])

  const showArticle = async (articleId) => {
    try {
      const { article } = await getHelpArticle(widgetKey, articleId)
      setOpenArticle(article)
    } catch (error) {
      setListState((current) => ({ ...current, errorMessage: error.message }))
    }
  }

  if (openArticle) {
    return (
      <div className={styles.helpCenter}>
        <HelpArticle article={openArticle} onBack={() => setOpenArticle(null)} />
      </div>
    )
  }

  const { articles, isLoading, errorMessage } = listState
  return (
    <div className={styles.helpCenter}>
      <TextInput
        label={t('widget.help.search')}
        type="search"
        maxLength={200}
        leadingIcon={<Search size={16} aria-hidden="true" />}
        value={searchText}
        onChange={(event) => setSearchText(event.target.value)}
      />
      {isLoading && (
        <div className={styles.loading}>
          <Spinner />
        </div>
      )}
      {errorMessage && (
        <p className={styles.errorMessage} role="alert">
          {errorMessage}
        </p>
      )}
      {!isLoading && !errorMessage && articles.length === 0 && (
        <p className={styles.empty} role="status">
          {t(isSearching ? 'widget.help.noMatch' : 'widget.help.empty')}
        </p>
      )}
      {articles.length > 0 && (
        <ul className={styles.list}>
          {articles.map((article) => (
            <li key={article.id}>
              <button type="button" className={styles.articleButton} onClick={() => showArticle(article.id)}>
                {article.title}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
