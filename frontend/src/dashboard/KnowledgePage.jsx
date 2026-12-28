import { useState } from 'react'
import { BookOpen, Plus, Search } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { ARTICLE_LIST_LIMIT, getKnowledgeArticle } from '../api/knowledgeArticlesApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useKnowledgeArticles } from '../hooks/useKnowledgeArticles.js'
import { useToast } from '../hooks/useToast.jsx'
import { isStaffManager } from '../utils/staffRoles.js'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { StaffPage } from '../components/layout/StaffPage'
import { ArticleFormDrawer } from '../components/knowledge/ArticleFormDrawer'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import styles from './DashboardTablePage.module.css'

// Knowledge base: the articles the AI answers from. Search is the server's full-text search. The list only
// carries a preview, so opening an article fetches its full text. Articles are not part of the configuration
// versions, so a save says "Article saved." and not a version number.
export function KnowledgePage() {
  useDocumentTitle(t('Knowledge base'))
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const [searchText, setSearchText] = useState('')
  const { articles, isLoading, errorMessage, createArticle, updateArticle, removeArticle } = useKnowledgeArticles(searchText)
  const [drawerState, setDrawerState] = useState({ isOpen: false, key: 0, article: null })
  const [openingArticleId, setOpeningArticleId] = useState(null)
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const canManage = isStaffManager(currentUser)
  const isSearching = searchText.trim().length > 0

  const openNewArticle = () => setDrawerState((current) => ({ isOpen: true, key: current.key + 1, article: null }))

  // The list only has a preview, so the full text is fetched first and the drawer opens once with it.
  const openArticle = async (articleSummary) => {
    if (openingArticleId) {
      return
    }
    setOpeningArticleId(articleSummary.id)
    try {
      const articleResponse = await getKnowledgeArticle(articleSummary.id)
      setDrawerState((current) => ({ isOpen: true, key: current.key + 1, article: articleResponse.article }))
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setOpeningArticleId(null)
    }
  }

  const closeDrawer = () => setDrawerState((current) => ({ ...current, isOpen: false }))

  const saveArticle = async (articleFields) => {
    try {
      if (drawerState.article) {
        await updateArticle(drawerState.article.id, articleFields)
      } else {
        await createArticle(articleFields)
      }
      showToast({ tone: 'success', message: t('Article saved.') })
      closeDrawer()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    }
  }

  const confirmDelete = async () => {
    setIsDeleting(true)
    try {
      await removeArticle(drawerState.article.id)
      showToast({ tone: 'success', message: t('Article deleted.') })
      setIsDeleteConfirmOpen(false)
      closeDrawer()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsDeleting(false)
    }
  }

  const columns = [
    {
      key: 'title',
      header: t('Article'),
      render: (article) => (
        <div className={styles.titleCell}>
          <span className={styles.primaryText}>{article.title}</span>
          {article.isPublic && (
            <div className={styles.chips}>
              <span className={styles.chip}>{t('Public')}</span>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'tags',
      header: t('Tags'),
      render: (article) => (
        <div className={styles.chips}>
          {article.tags.map((tag) => (
            <span key={tag} className={styles.chip}>
              {tag}
            </span>
          ))}
        </div>
      ),
    },
    { key: 'language', header: t('Language'), width: 100, render: (article) => <span className={styles.languageText}>{article.language}</span> },
    {
      key: 'preview',
      header: t('Preview'),
      render: (article) => (
        <div className={styles.titleCell}>
          <span className={styles.secondaryText}>{article.bodyPreview}</span>
        </div>
      ),
    },
    { key: 'updated', header: t('Updated'), width: 130, render: (article) => formatEuropeanDate(article.updatedAt) },
  ]

  const writeButton = canManage ? (
    <Button leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={openNewArticle}>
      {articles.length === 0 && !isSearching ? t('Write your first article') : t('New article')}
    </Button>
  ) : null

  return (
    <StaffPage
      title={t('Knowledge base')}
      subtitle={
        canManage
          ? t('The AI answers only from these articles, your rules and your settings.')
          : t('What the AI may use to answer. Only owners and admins can change the articles.')
      }
      navbarActions={writeButton}
    >
      <div className={styles.toolbar}>
        <TextInput
          label={t('Search articles')}
          type="search"
          placeholder={t('Search by title or text')}
          leadingIcon={<Search size={16} />}
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
        />
      </div>

      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={4} columnCount={4} label={t('Loading articles')} />}
        {!isLoading && errorMessage && (
          <EmptyState icon={<BookOpen size={24} />} title={t('The articles could not be loaded')} description={errorMessage} />
        )}
        {!isLoading && !errorMessage && articles.length === 0 && (
          <EmptyState
            icon={<BookOpen size={24} />}
            title={isSearching ? t('No article matches your search') : t('No articles yet')}
            description={
              isSearching
                ? t('Try different words, or clear the search.')
                : t('Write what customers ask most, for example: “Return policy: customers can return items within 30 days of delivery...”.')
            }
            action={isSearching ? null : writeButton}
          />
        )}
        {!isLoading && !errorMessage && articles.length > 0 && (
          <>
            <DataTable
              caption={t('Knowledge articles')}
              columns={columns}
              rows={articles}
              getRowId={(article) => article.id}
              onRowClick={canManage ? openArticle : null}
            />
            {articles.length >= ARTICLE_LIST_LIMIT && (
              <p className={styles.footnote}>{t('Showing the first {{limit}} articles. Search to find others.', { limit: ARTICLE_LIST_LIMIT })}</p>
            )}
          </>
        )}
      </Card>

      <ArticleFormDrawer
        key={drawerState.key}
        article={drawerState.article}
        isOpen={drawerState.isOpen}
        onClose={closeDrawer}
        onSave={saveArticle}
        onDelete={() => setIsDeleteConfirmOpen(true)}
      />
      <ConfirmDialog
        isOpen={isDeleteConfirmOpen}
        title={t('Delete this article?')}
        description={t('The AI will no longer use it to answer customers.')}
        confirmLabel={t('Delete article')}
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        isWorking={isDeleting}
      />
    </StaffPage>
  )
}
