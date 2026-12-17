import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppProviders } from './providers';
import { appRoutes } from './router';

function renderAt(path: string) {
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('app router', () => {
  it('shows the 404 page for /groups', async () => {
    renderAt('/groups');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText('/groups')).toBeInTheDocument();
  });

  it('shows the 404 page for /notifications after T-11 removal', async () => {
    renderAt('/notifications');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText('/notifications')).toBeInTheDocument();
  });

  it('shows the 404 page for an unknown URL', async () => {
    renderAt('/this-page-does-not-exist');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText('/this-page-does-not-exist')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to home feed/i })).toHaveAttribute('href', '/');
  });

  it.each([
    '/search',
    '/search?q=retrieval&type=article',
    '/communities',
    '/recommendations',
    '/communities/atlas',
    '/communities/atlas/members',
    '/communities/atlas/new',
    '/admin/communities',
    '/articles',
    '/articles/new',
    '/issues',
    '/issues/new',
    '/admin/taxonomy',
    '/profile/articles',
    '/profile/issues',
    '/u/mira/articles',
    '/u/mira/issues',
    '/ai-assistant',
  ])('redirects guest visits on %s to sign in instead of 404', async (path) => {
    renderAt(path);

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Page not found' })).not.toBeInTheDocument();
  });
});
