import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>()
  return {
    ...actual,
    useTranslation: () => ({
      t: (
        key: string,
        fallbackOrOptions?: string | { defaultValue?: string; version?: string }
      ) => {
        if (typeof fallbackOrOptions === 'string') {
          return fallbackOrOptions
        }
        if (fallbackOrOptions?.defaultValue) {
          return fallbackOrOptions.defaultValue.replace(
            '{{version}}',
            fallbackOrOptions.version ?? ''
          )
        }
        return key
      },
    }),
  }
})

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    fetchClusterSecrets: vi.fn(),
  }
})

import { fetchClusterSecrets } from '@/lib/api'

import { ClusterDialog } from './cluster-dialog'

beforeEach(() => {
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  vi.stubGlobal('ResizeObserver', ResizeObserverMock)
  vi.mocked(fetchClusterSecrets).mockReset()
})

describe('ClusterDialog', () => {
  it('keeps create disabled until connection test succeeds', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const onTestConnection = vi
      .fn()
      .mockResolvedValue({ message: 'ok', version: 'v1.30.0' })

    render(
      <ClusterDialog
        open
        onOpenChange={() => {}}
        onSubmit={onSubmit}
        onTestConnection={onTestConnection}
      />
    )

    const nameInput = screen.getByLabelText('Cluster Name *')
    const configInput = screen.getByLabelText('Kubeconfig *')
    const addButton = screen.getByRole('button', { name: 'Add Cluster' })
    const testButton = screen.getByRole('button', { name: 'Test Connection' })

    expect(addButton).toBeDisabled()
    expect(testButton).toBeDisabled()

    await user.type(nameInput, 'dev-cluster')
    await user.type(configInput, 'apiVersion: v1')

    expect(testButton).toBeEnabled()
    expect(addButton).toBeDisabled()

    await user.click(testButton)

    await waitFor(() => expect(onTestConnection).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(addButton).toBeEnabled())

    await user.type(configInput, '\nkind: Config')

    await waitFor(() => expect(addButton).toBeDisabled())
  })

  it('keeps create disabled when connection test fails', async () => {
    const user = userEvent.setup()
    const onTestConnection = vi.fn().mockRejectedValue(new Error('connection failed'))

    render(
      <ClusterDialog
        open
        onOpenChange={() => {}}
        onSubmit={() => {}}
        onTestConnection={onTestConnection}
      />
    )

    await user.type(screen.getByLabelText('Cluster Name *'), 'dev-cluster')
    await user.type(screen.getByLabelText('Kubeconfig *'), 'apiVersion: v1')
    await user.click(screen.getByRole('button', { name: 'Test Connection' }))

    await waitFor(() => expect(onTestConnection).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Add Cluster' })).toBeDisabled()
    )
  })

  it('requires and runs connection test when editing an existing cluster', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const onTestConnection = vi
      .fn()
      .mockResolvedValue({ message: 'ok', version: 'v1.31.0' })

    render(
      <ClusterDialog
        open
        cluster={{
          id: 42,
          name: 'prod',
          description: 'Production',
          enabled: true,
          inCluster: false,
          isDefault: false,
          createdAt: '',
          updatedAt: '',
          prometheusURL: 'https://prometheus.example.com',
        }}
        onOpenChange={() => {}}
        onSubmit={onSubmit}
        onTestConnection={onTestConnection}
      />
    )

    const saveButton = screen.getByRole('button', { name: 'Save Changes' })
    const testButton = screen.getByRole('button', { name: 'Test Connection' })

    expect(testButton).toBeEnabled()
    expect(saveButton).toBeDisabled()

    await user.click(testButton)

    await waitFor(() =>
      expect(onTestConnection).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 42,
          name: 'prod',
          config: '',
          prometheusURL: 'https://prometheus.example.com',
        })
      )
    )
    await waitFor(() => expect(saveButton).toBeEnabled())
  })

  it('hides the Prometheus credentials until a URL is set', async () => {
    const user = userEvent.setup()

    render(
      <ClusterDialog
        open
        onOpenChange={() => {}}
        onSubmit={() => {}}
        onTestConnection={vi.fn()}
      />
    )

    expect(screen.queryByLabelText('Username', { selector: 'input' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Password', { selector: 'input' })).not.toBeInTheDocument()

    await user.type(
      screen.getByLabelText('Prometheus URL', { selector: 'input' }),
      'https://prometheus.example.com'
    )

    expect(screen.getByLabelText('Username', { selector: 'input' })).toBeInTheDocument()
    expect(screen.getByLabelText('Password', { selector: 'input' })).toBeInTheDocument()
  })

  it('submits Prometheus basic auth credentials', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    const onTestConnection = vi
      .fn()
      .mockResolvedValue({ message: 'ok', version: 'v1.31.0' })

    render(
      <ClusterDialog
        open
        onOpenChange={() => {}}
        onSubmit={onSubmit}
        onTestConnection={onTestConnection}
      />
    )

    await user.type(screen.getByLabelText('Cluster Name *'), 'dev-cluster')
    await user.type(screen.getByLabelText('Kubeconfig *'), 'apiVersion: v1')
    await user.type(
      screen.getByLabelText('Prometheus URL', { selector: 'input' }),
      'https://prometheus.example.com'
    )
    await user.type(screen.getByLabelText('Username', { selector: 'input' }), 'admin')
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 's3cret')

    await user.click(screen.getByRole('button', { name: 'Test Connection' }))
    await waitFor(() => expect(onTestConnection).toHaveBeenCalledTimes(1))

    await waitFor(() =>
      expect(onTestConnection).toHaveBeenCalledWith(
        expect.objectContaining({
          prometheusURL: 'https://prometheus.example.com',
          prometheusUsername: 'admin',
          prometheusPassword: 's3cret',
        })
      )
    )

    await user.click(screen.getByRole('button', { name: 'Add Cluster' }))

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          prometheusURL: 'https://prometheus.example.com',
          prometheusUsername: 'admin',
          prometheusPassword: 's3cret',
        })
      )
    )
    // Local-only state must never reach the API payload.
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty(
      'prometheusPasswordConfigured'
    )
  })

  it('keeps the stored password when editing without retyping it', async () => {
    const user = userEvent.setup()
    const onTestConnection = vi
      .fn()
      .mockResolvedValue({ message: 'ok', version: 'v1.31.0' })

    render(
      <ClusterDialog
        open
        cluster={{
          id: 7,
          name: 'prod',
          description: '',
          enabled: true,
          inCluster: false,
          isDefault: false,
          createdAt: '',
          updatedAt: '',
          prometheusURL: 'https://prometheus.example.com',
          prometheusUsername: 'admin',
          prometheusPasswordConfigured: true,
        }}
        onOpenChange={() => {}}
        onSubmit={() => {}}
        onTestConnection={onTestConnection}
      />
    )

    const passwordInput = screen.getByLabelText('Password', { selector: 'input' })
    expect(passwordInput).toHaveValue('')
    expect(passwordInput).toHaveAttribute(
      'placeholder',
      'Leave empty to keep current password'
    )

    await user.click(screen.getByRole('button', { name: 'Test Connection' }))

    await waitFor(() =>
      expect(onTestConnection).toHaveBeenCalledWith(
        expect.objectContaining({
          prometheusUsername: 'admin',
          prometheusPassword: '',
        })
      )
    )
  })

  it('invalidates a successful connection test when credentials change', async () => {
    const user = userEvent.setup()
    const onTestConnection = vi
      .fn()
      .mockResolvedValue({ message: 'ok', version: 'v1.31.0' })

    render(
      <ClusterDialog
        open
        onOpenChange={() => {}}
        onSubmit={() => {}}
        onTestConnection={onTestConnection}
      />
    )

    await user.type(screen.getByLabelText('Cluster Name *'), 'dev-cluster')
    await user.type(screen.getByLabelText('Kubeconfig *'), 'apiVersion: v1')
    await user.type(
      screen.getByLabelText('Prometheus URL', { selector: 'input' }),
      'https://prometheus.example.com'
    )
    await user.type(screen.getByLabelText('Username', { selector: 'input' }), 'admin')
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 'secret')

    await user.click(screen.getByRole('button', { name: 'Test Connection' }))

    const addButton = screen.getByRole('button', { name: 'Add Cluster' })
    await waitFor(() => expect(addButton).toBeEnabled())

    await user.type(screen.getByLabelText('Password', { selector: 'input' }), '-changed')

    await waitFor(() => expect(addButton).toBeDisabled())
  })

  it('reveals the stored kubeconfig only after the eye icon is clicked', async () => {
    const user = userEvent.setup()
    vi.mocked(fetchClusterSecrets).mockResolvedValue({
      config: 'apiVersion: v1\nkind: Config',
      prometheusPassword: '',
    })

    render(
      <ClusterDialog
        open
        cluster={{
          id: 11,
          name: 'prod',
          description: '',
          enabled: true,
          inCluster: false,
          isDefault: false,
          createdAt: '',
          updatedAt: '',
          configConfigured: true,
        }}
        onOpenChange={() => {}}
        onSubmit={() => {}}
        onTestConnection={vi.fn()}
      />
    )

    const configInput = screen.getByLabelText('Kubeconfig')
    expect(configInput).toHaveValue('')
    expect(configInput).toHaveAttribute(
      'placeholder',
      'The stored kubeconfig is hidden. Click the eye icon to view it.'
    )
    expect(fetchClusterSecrets).not.toHaveBeenCalled()

    await user.click(
      screen.getByRole('button', { name: 'Show stored kubeconfig' })
    )

    await waitFor(() =>
      expect(configInput).toHaveValue('apiVersion: v1\nkind: Config')
    )
    expect(fetchClusterSecrets).toHaveBeenCalledWith(11)
    expect(configInput).not.toHaveAttribute('readonly')

    await user.click(screen.getByRole('button', { name: 'Hide kubeconfig' }))

    expect(configInput).toHaveAttribute('readonly')
    expect(configInput).toHaveClass('blur-sm')
  })

  it('reveals the stored Prometheus password on demand and masks it again', async () => {
    const user = userEvent.setup()
    vi.mocked(fetchClusterSecrets).mockResolvedValue({
      config: '',
      prometheusPassword: 's3cret',
    })

    render(
      <ClusterDialog
        open
        cluster={{
          id: 12,
          name: 'prod',
          description: '',
          enabled: true,
          inCluster: false,
          isDefault: false,
          createdAt: '',
          updatedAt: '',
          prometheusURL: 'https://prometheus.example.com',
          prometheusUsername: 'admin',
          prometheusPasswordConfigured: true,
        }}
        onOpenChange={() => {}}
        onSubmit={() => {}}
        onTestConnection={vi.fn()}
      />
    )

    const passwordInput = screen.getByLabelText('Password', {
      selector: 'input',
    })
    expect(passwordInput).toHaveValue('')
    expect(passwordInput).toHaveAttribute('type', 'password')

    await user.click(
      screen.getByRole('button', { name: 'Show stored password' })
    )

    await waitFor(() => expect(passwordInput).toHaveValue('s3cret'))
    expect(passwordInput).toHaveAttribute('type', 'text')

    await user.click(screen.getByRole('button', { name: 'Hide password' }))

    expect(passwordInput).toHaveAttribute('type', 'password')
    expect(passwordInput).toHaveValue('s3cret')
  })

  it('keeps the secret hidden and reports an error when loading fails', async () => {
    const user = userEvent.setup()
    vi.mocked(fetchClusterSecrets).mockRejectedValue(new Error('boom'))

    render(
      <ClusterDialog
        open
        cluster={{
          id: 13,
          name: 'prod',
          description: '',
          enabled: true,
          inCluster: false,
          isDefault: false,
          createdAt: '',
          updatedAt: '',
          configConfigured: true,
        }}
        onOpenChange={() => {}}
        onSubmit={() => {}}
        onTestConnection={vi.fn()}
      />
    )

    await user.click(
      screen.getByRole('button', { name: 'Show stored kubeconfig' })
    )

    await waitFor(() =>
      expect(
        screen.getByText('Failed to load the stored secret. Please try again.')
      ).toBeInTheDocument()
    )
    expect(screen.getByLabelText('Kubeconfig')).toHaveValue('')
    expect(
      screen.getByRole('button', { name: 'Show stored kubeconfig' })
    ).toBeInTheDocument()
  })
})
