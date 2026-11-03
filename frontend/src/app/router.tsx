import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import { AuthLayout } from '@/layouts/AuthLayout';
import { MainLayout } from '@/layouts/MainLayout';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { ProtectedRoute } from '@/routes/ProtectedRoute';
import { EditProfilePage, LoginPage, ProfilePage, RegisterPage } from '@features/account';
import { AiAssistantPage } from '@features/ai-assistant';
import { ArticlesPage } from '@features/article';
import { HomePage, PostComposerPage, PostDetailPage } from '@features/feed';
import { GroupsPage } from '@features/group';
import { IssuesPage } from '@features/issue';
import { NotificationsPage } from '@features/notification';
import { RecommendationsPage } from '@features/recommendation';
import { SearchPage } from '@features/search';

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
      { path: '/u/:username', element: <ProfilePage /> },
      { path: '/posts/:postId', element: <PostDetailPage /> },
      { path: '/articles', element: <ArticlesPage /> },
      { path: '/issues', element: <IssuesPage /> },
      { path: '/groups', element: <GroupsPage /> },
      { path: '/search', element: <SearchPage /> },
      { path: '/recommendations', element: <RecommendationsPage /> },
      {
        element: <ProtectedRoute />,
        children: [
          { path: '/profile', element: <ProfilePage /> },
          { path: '/profile/edit', element: <EditProfilePage /> },
          { path: '/posts/new', element: <PostComposerPage /> },
          { path: '/ai-assistant', element: <AiAssistantPage /> },
          { path: '/notifications', element: <NotificationsPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const appRouter = createBrowserRouter(appRoutes);
