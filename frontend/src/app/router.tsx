import { SavedPage } from '@/pages/SavedPage';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import { env } from '@/config/env';
import { AuthLayout } from '@/layouts/AuthLayout';
import { MainLayout } from '@/layouts/MainLayout';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { AdminRoute } from '@/routes/AdminRoute';
import { DevStyleGuideRoute } from '@/routes/DevStyleGuideRoute';
import { HomeRoute } from '@/routes/HomeRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import {
  EditProfilePage,
  LoginPage,
  ProfilePage,
  RegisterPage,
  SettingsPage,
  WelcomePage,
} from '@features/account';
import {
  ArticleDetailPage,
  ArticleEditorPage,
  ArticlesPage,
  TaxonomyAdminPage,
} from '@features/article';
import { CommunitiesPage, CommunityPage, ReviewQueue } from '@features/community';
import { PostComposerPage, PostDetailPage, PostEditPage } from '@features/feed';
import { IssueDetailPage, IssueEditorPage, IssuesPage } from '@features/issue';
import { RecommendationsPage } from '@features/recommendation';
import { SearchPage } from '@features/search';

const devOnlyRoutes: RouteObject[] = env.isDev
  ? [
      { path: '/style-guide', element: <DevStyleGuideRoute /> },
      { path: '/dev/style-guide', element: <DevStyleGuideRoute /> },
    ]
  : [];

export const appRoutes: RouteObject[] = [
  {
    element: <AuthLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/welcome', element: <WelcomePage /> },
    ],
  },
  {
    element: <MainLayout />,
    children: [
      { path: '/', element: <HomeRoute /> },
      ...devOnlyRoutes,
      {
        element: <ProtectedRoute />,
        // Backend APIs for search, profiles, posts, articles, and taxonomy require a signed-in member.
        children: [
          { path: '/saved', element: <SavedPage /> },
          { path: '/search', element: <SearchPage /> },
          { path: '/explore', element: <RecommendationsPage /> },
          { path: '/recommendations', element: <Navigate to="/explore" replace /> },
          { path: '/communities', element: <CommunitiesPage /> },
          { path: '/communities/:communityId', element: <CommunityPage /> },
          { path: '/communities/:communityId/new', element: <CommunityPage view="compose" /> },
          { path: '/communities/:communityId/members', element: <CommunityPage view="members" /> },
          {
            path: '/admin/communities',
            element: (
              <AdminRoute>
                <ReviewQueue />
              </AdminRoute>
            ),
          },
          { path: '/profile', element: <ProfilePage /> },
          { path: '/profile/articles', element: <ProfilePage section="articles" /> },
          { path: '/profile/issues', element: <ProfilePage section="issues" /> },
          { path: '/profile/edit', element: <EditProfilePage /> },
          { path: '/u/:username', element: <ProfilePage /> },
          { path: '/u/:username/articles', element: <ProfilePage section="articles" /> },
          { path: '/u/:username/issues', element: <ProfilePage section="issues" /> },
          { path: '/u/:username/followers', element: <ProfilePage section="followers" /> },
          { path: '/u/:username/following', element: <ProfilePage section="following" /> },
          { path: '/settings', element: <SettingsPage /> },
          { path: '/posts/new', element: <PostComposerPage /> },
          { path: '/posts/:postId', element: <PostDetailPage /> },
          { path: '/posts/:postId/edit', element: <PostEditPage /> },
          { path: '/articles', element: <ArticlesPage /> },
          { path: '/articles/new', element: <ArticleEditorPage mode="create" /> },
          { path: '/articles/:articleId', element: <ArticleDetailPage /> },
          { path: '/articles/:articleId/edit', element: <ArticleEditorPage mode="edit" /> },
          { path: '/issues', element: <IssuesPage /> },
          { path: '/issues/new', element: <IssueEditorPage mode="create" /> },
          { path: '/issues/:issueId', element: <IssueDetailPage /> },
          { path: '/issues/:issueId/edit', element: <IssueEditorPage mode="edit" /> },
          {
            path: '/admin/taxonomy',
            element: (
              <AdminRoute>
                <TaxonomyAdminPage />
              </AdminRoute>
            ),
          },
          { path: '/ai-assistant', element: <Navigate to="/posts/new" replace /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const appRouter = createBrowserRouter(appRoutes);
