import { useState } from 'react'
import { Plus, Workflow } from 'lucide-react'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useBusinessRules } from '../hooks/useBusinessRules.js'
import { useToast } from '../hooks/useToast.jsx'
import { isStaffManager } from '../utils/staffRoles.js'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { StaffPage } from '../components/layout/StaffPage'
import { RuleFormDrawer } from '../components/rules/RuleFormDrawer'
import { RuleTemplatesDialog } from '../components/rules/RuleTemplatesDialog'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { SeverityPill } from '../components/ui/SeverityPill'
import { SkeletonRows } from '../components/ui/Skeleton'
import { Switch } from '../components/ui/Switch'
import styles from './DashboardTablePage.module.css'

// Business rules: the policies every reply is checked against. Every staff role can read; only owners and
// admins can write (the server decides, the UI just hides what a role cannot use).
// Each save is a new configuration version, so the toast says which one.
export function RulesPage() {
  useDocumentTitle('Business rules')
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const { rules, isLoading, errorMessage, createRule, updateRule, removeRule, reloadRules } = useBusinessRules()
  const [editedRule, setEditedRule] = useState(null)
  const [template, setTemplate] = useState(/** @type {any} */ (null))
  const [isTemplatesOpen, setIsTemplatesOpen] = useState(false)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [drawerKey, setDrawerKey] = useState(0)
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [busyRuleId, setBusyRuleId] = useState(null)
  const canManage = isStaffManager(currentUser)

  // chosenTemplate: the starter rule a new rule begins with (#241).
  const openDrawer = (rule, chosenTemplate = null) => {
    setIsTemplatesOpen(false)
    setEditedRule(rule)
    setTemplate(chosenTemplate)
    setDrawerKey((key) => key + 1)
    setIsDrawerOpen(true)
  }

  // A failed write shows the server's message; a 403 also reloads, because the role may have changed.
  const showWriteError = (error) => {
    showToast({ tone: 'error', message: error.message })
    if (error.statusCode === 403) {
      reloadRules()
    }
  }

  const saveRule = async (ruleFields) => {
    try {
      const saveResponse = editedRule ? await updateRule(editedRule.id, ruleFields) : await createRule(ruleFields)
      showToast({ tone: 'success', message: `Saved as configuration version ${saveResponse.configVersion.versionNumber}` })
      setIsDrawerOpen(false)
    } catch (error) {
      showWriteError(error)
    }
  }

  const toggleRule = async (rule, isEnabled) => {
    setBusyRuleId(rule.id)
    try {
      const toggleResponse = await updateRule(rule.id, { isEnabled })
      showToast({ tone: 'success', message: `Saved as configuration version ${toggleResponse.configVersion.versionNumber}` })
    } catch (error) {
      showWriteError(error)
    } finally {
      setBusyRuleId(null)
    }
  }

  const confirmDelete = async () => {
    setIsDeleting(true)
    try {
      const deleteResponse = await removeRule(editedRule.id)
      showToast({ tone: 'success', message: `Rule deleted. Saved as configuration version ${deleteResponse.configVersion.versionNumber}` })
      setIsDeleteConfirmOpen(false)
      setIsDrawerOpen(false)
    } catch (error) {
      showWriteError(error)
    } finally {
      setIsDeleting(false)
    }
  }

  const columns = [
    {
      key: 'title',
      header: 'Rule',
      render: (rule) => (
        <span className={styles.titleCell}>
          <span className={styles.primaryText}>{rule.title}</span>
          <span className={styles.secondaryText}>{rule.description}</span>
        </span>
      ),
    },
    { key: 'severity', header: 'Severity', width: 120, render: (rule) => <SeverityPill severity={rule.severity} /> },
    {
      key: 'enabled',
      header: 'Enabled',
      width: 110,
      stopsRowClick: true,
      render: (rule) =>
        canManage ? (
          <Switch
            label={`${rule.title} is ${rule.isEnabled ? 'enabled' : 'disabled'}`}
            isChecked={rule.isEnabled}
            onChange={(isEnabled) => toggleRule(rule, isEnabled)}
            disabled={busyRuleId === rule.id}
          />
        ) : (
          <span className={rule.isEnabled ? styles.onText : styles.offText}>{rule.isEnabled ? 'On' : 'Off'}</span>
        ),
    },
    { key: 'updated', header: 'Last updated', width: 140, render: (rule) => formatEuropeanDate(rule.updatedAt) },
  ]

  const addRuleButtons = canManage ? (
    <div className={styles.buttons}>
      <Button variant="secondary" onClick={() => setIsTemplatesOpen(true)}>
        Use a template
      </Button>
      <Button leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => openDrawer(null)}>
        New rule
      </Button>
    </div>
  ) : null

  return (
    <StaffPage
      title="Business rules"
      subtitle={`Plain-language policies that every reply is checked against.${canManage ? '' : ' Only owners and admins can change them.'}`}
      navbarActions={addRuleButtons}
    >
      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={4} columnCount={4} label="Loading rules" />}
        {!isLoading && errorMessage && (
          <EmptyState
            icon={<Workflow size={24} />}
            title="The rules could not be loaded"
            description={errorMessage}
            action={<Button variant="secondary" onClick={reloadRules}>Try again</Button>}
          />
        )}
        {!isLoading && !errorMessage && rules.length === 0 && (
          <EmptyState
            icon={<Workflow size={24} />}
            title="No rules yet"
            description="Add a rule such as “Never guarantee delivery dates”. The review checks every reply against it."
            action={addRuleButtons}
          />
        )}
        {!isLoading && !errorMessage && rules.length > 0 && (
          <DataTable
            caption="Business rules"
            columns={columns}
            rows={rules}
            getRowId={(rule) => rule.id}
            onRowClick={canManage ? (rule) => openDrawer(rule) : null}
          />
        )}
      </Card>

      <RuleFormDrawer
        key={drawerKey}
        rule={editedRule}
        template={template}
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        onSave={saveRule}
        onDelete={() => setIsDeleteConfirmOpen(true)}
      />
      <RuleTemplatesDialog
        isOpen={isTemplatesOpen}
        onClose={() => setIsTemplatesOpen(false)}
        onSelect={(chosenTemplate) => openDrawer(null, chosenTemplate)}
        usedTitles={rules.map((rule) => rule.title)}
      />
      <ConfirmDialog
        isOpen={isDeleteConfirmOpen}
        title="Delete this rule?"
        description="Replies will no longer be checked against it. This is saved as a new configuration version."
        confirmLabel="Delete rule"
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        isWorking={isDeleting}
      />
    </StaffPage>
  )
}
