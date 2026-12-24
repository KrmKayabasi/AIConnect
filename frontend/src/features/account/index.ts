export { CommonGround } from './components/CommonGround';
export { AuthProvider } from './context/AuthContext';
export type { AuthProviderProps } from './context/AuthContext';
export type { AuthContextValue, LogoutOptions } from './context/auth-context';
export { useAuth } from './hooks/useAuth';
export { InterestPicker } from './components/InterestPicker';
export type { InterestPickerProps } from './components/InterestPicker';
export { profileQueryKey, useProfile } from './hooks/useProfile';
export { tagsQueryKey, useTags } from './hooks/useTags';
export {
  deleteAccount,
  getMe,
  getProfile,
  getProfileByUsername,
  getPlatformStats,
  getTags,
  login as loginRequest,
  logout as logoutRequest,
  mapUserResponseToAuthUser,
  refresh as refreshTokenRequest,
  register as registerRequest,
  removeAvatar,
  sanitizeAvatarUrl,
  updateMe,
  uploadAvatar,
} from './api/accountApi';
export type { SanitizeAvatarUrlOptions, UploadAvatarOptions } from './api/accountApi';
export { parseAccountApiError } from './api/accountErrors';
export type { ParsedAccountError } from './api/accountErrors';
export { WelcomePage } from './pages/WelcomePage';
export { LoginPage } from './pages/LoginPage';
export type { LoginPageProps, LoginFormValues } from './pages/LoginPage';
export { RegisterPage } from './pages/RegisterPage';
export type { RegisterPageProps, RegisterFormValues } from './pages/RegisterPage';
export { ProfilePage } from './pages/ProfilePage';
export type { ProfilePageProps, ProfileSection } from './pages/ProfilePage';
export { EditProfilePage } from './pages/EditProfilePage';
export type { EditProfilePageProps } from './pages/EditProfilePage';
export { SettingsPage } from './pages/SettingsPage';
export type { SettingsPageProps } from './pages/SettingsPage';
