import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { env } from '@/config/env';
import { AuthLayout } from '@/layouts/AuthLayout';
import { MainLayout } from '@/layouts/MainLayout';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { DevStyleGuideRoute } from '@/routes/DevStyleGuideRoute';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import {
  EditProfilePage,
  LoginPage,
  ProfilePage,
  RegisterPage,
  SettingsPage,
} from '@features/account';
import { AiAssistantPage } from '@features/ai-assistant';
import { ArticlesPage } from '@features/article';
import { HomePage, PostComposerPage, PostDetailPage, PostEditPage } from '@features/feed';
import { CommunitiesPage } from '@features/community';
import { IssuesPage } from '@features/issue';
import { NotificationsPage } from '@features/notification';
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
    ],
  },
  {
    element: <MainLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/articles', element: <ArticlesPage /> },
      { path: '/issues', element: <IssuesPage /> },
      { path: '/communities', element: <CommunitiesPage /> },
      { path: '/search', element: <SearchPage /> },
      { path: '/recommendations', element: <RecommendationsPage /> },
      ...devOnlyRoutes,
      {
        element: <ProtectedRoute />,
        // Post and profile APIs require a signed-in member, so these screens do too.
        children: [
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
          { path: '/ai-assistant', element: <AiAssistantPage /> },
          { path: '/notifications', element: <NotificationsPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const appRouter = createBrowserRouter(appRoutes);
