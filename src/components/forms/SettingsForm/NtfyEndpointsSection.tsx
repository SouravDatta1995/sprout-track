'use client';

import React, { useId, useState } from 'react';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Switch } from '@/src/components/ui/switch';
import { useToast } from '@/src/components/ui/toast';
import { useLocalization } from '@/src/context/localization';
import { useTimezone } from '@/app/context/timezone';
import { formatDateTimeDisplay } from '@/src/utils/dateFormat';
import { Check, Copy, Loader2, Plus, Send, Trash2 } from 'lucide-react';

const DEFAULT_NTFY_SERVER_URL = 'https://ntfy.sh';

export interface NtfyEndpointItem {
  id: string;
  label: string;
  serverUrl: string;
  topic: string;
  hasAuthToken: boolean;
  enabled: boolean;
  includeImage: boolean;
  failureCount: number;
  lastFailureAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

interface NtfyEndpointsSectionProps {
  endpoints: NtfyEndpointItem[];
  loading: boolean;
  testingKey: string | null;
  onTest: (endpointId: string) => void;
  onChanged: () => Promise<void>;
}

function buildSubscribeUrl(serverUrl: string, topic: string): string {
  const base = (serverUrl.trim() || DEFAULT_NTFY_SERVER_URL).replace(/\/+$/, '');
  const cleanTopic = topic.trim() || 'your-topic';
  return `${base}/${cleanTopic}`;
}

export default function NtfyEndpointsSection({
  endpoints,
  loading,
  testingKey,
  onTest,
  onChanged,
}: NtfyEndpointsSectionProps) {
  const { t } = useLocalization();
  const { dateFormat, timeFormat } = useTimezone();
  const { showToast } = useToast();
  const idPrefix = useId();

  const [showAddForm, setShowAddForm] = useState(false);
  const [label, setLabel] = useState('');
  const [serverUrl, setServerUrl] = useState(DEFAULT_NTFY_SERVER_URL);
  const [topic, setTopic] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [includeImage, setIncludeImage] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const previewUrl = buildSubscribeUrl(serverUrl, topic);

  const getAuthHeaders = (): HeadersInit => {
    const token = localStorage.getItem('authToken');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const resetForm = () => {
    setLabel('');
    setServerUrl(DEFAULT_NTFY_SERVER_URL);
    setTopic('');
    setAuthToken('');
    setIncludeImage(true);
    setFormError(null);
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      showToast({
        variant: 'error',
        title: t('Error'),
        message: value,
        duration: 4000,
      });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedLabel = label.trim();
    const trimmedTopic = topic.trim();
    const trimmedServerUrl = serverUrl.trim() || DEFAULT_NTFY_SERVER_URL;

    if (!trimmedLabel || !trimmedTopic) {
      setFormError(t('Failed to save ntfy topic'));
      return;
    }

    try {
      setSaving(true);
      const response = await fetch('/api/notifications/ntfy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          label: trimmedLabel,
          serverUrl: trimmedServerUrl,
          topic: trimmedTopic,
          ...(authToken.trim() ? { authToken: authToken.trim() } : {}),
          includeImage,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        setFormError(data?.error || t('Failed to save ntfy topic'));
        return;
      }

      showToast({
        variant: 'success',
        title: t('Success'),
        message: t('ntfy topic added'),
        duration: 3000,
      });
      resetForm();
      setShowAddForm(false);
      await onChanged();
    } catch (error: unknown) {
      setFormError(
        error instanceof Error ? error.message : t('Failed to save ntfy topic'),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (endpoint: NtfyEndpointItem, checked: boolean) => {
    try {
      setTogglingId(endpoint.id);
      const response = await fetch(`/api/notifications/ntfy/${endpoint.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ enabled: checked }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(data?.error || t('Failed to update ntfy topic'));
      }

      await onChanged();
    } catch (error: unknown) {
      showToast({
        variant: 'error',
        title: t('Error'),
        message:
          error instanceof Error ? error.message : t('Failed to update ntfy topic'),
        duration: 5000,
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async (endpoint: NtfyEndpointItem) => {
    try {
      setDeletingId(endpoint.id);
      const response = await fetch(`/api/notifications/ntfy/${endpoint.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(data?.error || t('Failed to remove ntfy topic'));
      }

      showToast({
        variant: 'success',
        title: t('Success'),
        message: t('ntfy topic removed'),
        duration: 3000,
      });
      await onChanged();
    } catch (error: unknown) {
      showToast({
        variant: 'error',
        title: t('Error'),
        message:
          error instanceof Error ? error.message : t('Failed to remove ntfy topic'),
        duration: 5000,
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label className="form-label">{t('ntfy Endpoints')}</Label>
        {!showAddForm && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setFormError(null);
              setShowAddForm(true);
            }}
            disabled={loading}
          >
            <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
            {t('Add ntfy Topic')}
          </Button>
        )}
      </div>

      {showAddForm && (
        <Card>
          <CardContent className="p-4">
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label className="form-label" htmlFor={`${idPrefix}-label`}>
                    {t('Label')}
                  </Label>
                  <Input
                    id={`${idPrefix}-label`}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="My Phone"
                    maxLength={100}
                    required
                    disabled={saving}
                  />
                </div>
                <div>
                  <Label className="form-label" htmlFor={`${idPrefix}-server`}>
                    {t('Server URL')}
                  </Label>
                  <Input
                    id={`${idPrefix}-server`}
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder={DEFAULT_NTFY_SERVER_URL}
                    required
                    disabled={saving}
                  />
                </div>
                <div>
                  <Label className="form-label" htmlFor={`${idPrefix}-topic`}>
                    {t('Topic')}
                  </Label>
                  <Input
                    id={`${idPrefix}-topic`}
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="sprout-track-alerts"
                    maxLength={128}
                    required
                    disabled={saving}
                  />
                </div>
                <div>
                  <Label className="form-label" htmlFor={`${idPrefix}-token`}>
                    {t('Auth Token (optional)')}
                  </Label>
                  <Input
                    id={`${idPrefix}-token`}
                    type="password"
                    autoComplete="new-password"
                    value={authToken}
                    onChange={(e) => setAuthToken(e.target.value)}
                    placeholder="tk_..."
                    disabled={saving}
                  />
                  <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {t('Stored encrypted. Leave blank for public topics.')}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <Label className="text-sm" htmlFor={`${idPrefix}-include-image`}>
                  {t('Include progress image')}
                </Label>
                <Switch
                  id={`${idPrefix}-include-image`}
                  checked={includeImage}
                  onCheckedChange={setIncludeImage}
                  disabled={saving}
                />
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300 space-y-1.5">
                <p>
                  {t(
                    'Subscribe to this URL in the ntfy app on your phone to receive rich reminders with quick snooze actions.',
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded bg-white px-2 py-1 font-mono text-xs text-slate-800 border border-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700">
                    {previewUrl}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleCopy('preview', previewUrl)}
                    className="shrink-0 h-7 px-2"
                    aria-label={t('Copy')}
                  >
                    {copiedKey === 'preview' ? (
                      <>
                        <Check className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                        {t('Copied!')}
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                        {t('Copy')}
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
                >
                  {formError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    resetForm();
                    setShowAddForm(false);
                  }}
                  disabled={saving}
                >
                  {t('Cancel')}
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" aria-hidden="true" />
                      {t('Saving...')}
                    </>
                  ) : (
                    t('Save Topic')
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {endpoints.length === 0 && !showAddForm ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {t('No ntfy topics added yet')}
        </p>
      ) : (
        <div className="space-y-2">
          {endpoints.map((endpoint) => {
            const subscribeUrl = buildSubscribeUrl(endpoint.serverUrl, endpoint.topic);
            const isTesting = testingKey === `ntfy:${endpoint.id}`;
            const isToggling = togglingId === endpoint.id;
            const isDeleting = deletingId === endpoint.id;
            const rowBusy = loading || isTesting || isToggling || isDeleting;

            return (
              <Card key={endpoint.id}>
                <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3">
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Label className="form-label">{endpoint.label}</Label>
                      {!endpoint.enabled && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {t('Disabled')}
                        </span>
                      )}
                      {endpoint.hasAuthToken && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {t('Token')}
                        </span>
                      )}
                      {endpoint.includeImage && (
                        <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
                          {t('Image')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 max-w-full">
                      <code className="truncate text-xs font-mono text-gray-600 dark:text-gray-300">
                        {subscribeUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy(endpoint.id, subscribeUrl)}
                        className="shrink-0 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                        aria-label={t('Copy')}
                        title={copiedKey === endpoint.id ? t('Copied!') : t('Copy')}
                      >
                        {copiedKey === endpoint.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      {endpoint.lastSuccessAt
                        ? `${t('Last Success')}: ${formatDateTimeDisplay(
                            new Date(endpoint.lastSuccessAt),
                            dateFormat,
                            timeFormat,
                          )}`
                        : endpoint.lastFailureAt
                        ? `${t('Last Failure')}: ${formatDateTimeDisplay(
                            new Date(endpoint.lastFailureAt),
                            dateFormat,
                            timeFormat,
                          )}`
                        : ''}
                      {endpoint.failureCount > 0 && (
                        <span className="ml-2 text-red-600 dark:text-red-400">
                          ({endpoint.failureCount} {t('Failures')})
                        </span>
                      )}
                    </div>

                    {endpoint.lastError && (
                      <p className="text-xs text-red-600 dark:text-red-400 break-words">
                        {endpoint.lastError}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onTest(endpoint.id)}
                      disabled={rowBusy}
                    >
                      {isTesting ? (
                        <Loader2 className="h-4 w-4 mr-1.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="h-4 w-4 mr-1.5" aria-hidden="true" />
                      )}
                      {isTesting ? t('Sending...') : t('Send Test')}
                    </Button>
                    <Switch
                      checked={endpoint.enabled}
                      onCheckedChange={(checked) => handleToggleEnabled(endpoint, checked)}
                      disabled={rowBusy}
                      aria-label={endpoint.label}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleDelete(endpoint)}
                      disabled={rowBusy}
                      aria-label={t('Delete')}
                    >
                      {isDeleting ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
