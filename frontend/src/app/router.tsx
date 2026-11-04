<<<<<<< Updated upstream
import { createBrowserRouter, type RouteObject } from 'react-router-dom';
=======
import { createBrowserRouter } from 'react-router-dom';
import { env } from '@/config/env';
>>>>>>> Stashed changes
import { AuthLayout } from '@/layouts/AuthLayout';
import { MainLayout } from '@/layouts/MainLayout';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { DevStyleGuideRoute } from '@/routes/DevStyleGuideRoute';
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

<<<<<<< Updated upstream
export const appRoutes: RouteObject[] = [
=======
const devOnlyRoutes = env.isDev
  ? [
      { path: '/style-guide', element: <DevStyleGuideRoute /> },
      { path: '/dev/style-guide', element: <DevStyleGuideRoute /> },
    ]
  : [];

export const appRouter = createBrowserRouter([
>>>>>>> Stashed changes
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
      ...devOnlyRoutes,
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
