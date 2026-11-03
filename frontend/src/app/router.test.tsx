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
  it('shows the 404 page for an unknown URL', async () => {
    renderAt('/this-page-does-not-exist');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText('/this-page-does-not-exist')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to home feed/i })).toHaveAttribute('href', '/');
  });
});
