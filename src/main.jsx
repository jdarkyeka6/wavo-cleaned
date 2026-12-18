import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import './index.css'
import './ui-overrides.css'
import './admin.css'
import './premium-pro-chat-fix.css'
import './employee-work-visibility.css'
import './call-resilience.js'
import './call-signaling-resilience.js'
import './chat-call-peer-fix.js'
import './chat-keyboard-viewport.js'
import './chat-scroll-anchor.js'
import './place-markers.js'
import './waves-playback-boost.js'
import './waves-background-music.js'
import AccountDeletion from './AccountDeletion.jsx'
import AccountRecoveryEnhancement from './AccountRecoveryEnhancement.jsx'
import App from './App.jsx'
import GiftWavo from './GiftWavo.jsx'
import PublicPageMetadata from './PublicPageMetadata.jsx'
import AdminRoute from './AdminRoute.jsx'
import BlackPlanEnhancement from './BlackPlanEnhancement.jsx'
import CallContinuityBridge from './CallContinuityBridge.jsx'
import CallKitCoordinator from './CallKitCoordinator.jsx'
import CallQualityOverlay from './CallQualityOverlay.jsx'
import CallTimeoutGuard from './CallTimeoutGuard.jsx'
import ChatMotionCalls from './ChatMotionCalls.js'
import ColourPolish from './ColourPolish.jsx'
import ConfigError from './ConfigError.jsx'
import DropInVoice from './DropInVoice.jsx'
import EmployeeWorkTracking from './EmployeeWorkTrackingSafe.jsx'
import GroupMemberManager from './GroupMemberManager.jsx'
import GroupVideoCalls from './GroupVideoCalls.jsx'
import LiveActivityCoordinator from './LiveActivityCoordinator.jsx'
import NativeContentSafety from './NativeContentSafety.jsx'
import NativeReviewHardening from './NativeReviewHardening.jsx'
import NativeStoreKitBridge from './NativeStoreKitBridge.jsx'
import NotificationSetup from './NotificationSetup.jsx'
import PeopleDashboard from './PeopleDashboard.jsx'
import PersonalizedCore from './PersonalizedCore.jsx'
import Phase3Hub from './Phase3Hub.jsx'
import PlanComparison from './PlanComparison.jsx'
import PlusPlanEnhancement from './PlusPlanEnhancement.jsx'
import PremiumCosmeticsEnhancement from './PremiumCosmeticsEnhancement.jsx'
import PremiumProEnhancement from './PremiumProEnhancement.jsx'
import ProfileSupportEnhancement from './ProfileSupportEnhancement.jsx'
import SmartMessageActions from './SmartMessageActions.jsx'
import SpotifyPresenceCoordinator from './SpotifyPresenceCoordinator.jsx'
import SubscriptionManagement from './SubscriptionManagement.jsx'
import SupportPage from './SupportPage.jsx'
import UiEnhancements from './UiEnhancements.jsx'
import UsernameSettings from './UsernameSettings.jsx'
import WavoTogether from './WavoTogether.jsx'
import VideoWavesPage from './VideoWavesPage.jsx'
import { installAuthBootResilience } from './auth-boot-resilience.js'
import { isConfigured } from './lib/config'
import { installUiMode } from './lib/layout'
import { canUsePaidFeatures, isNativeApp } from './lib/platform'
import './responsive-platform.css'
import './responsive-platform-edge.css'
import './chat-keyboard-viewport.css'
import './chat-viewport-final.css'
import './wavo-ui-refresh.css'
import './chat-polish.css'
import './ui-layout-final.css'
import './ui-mobile-cleanup.css'
import './ui-bottom-nav-fix.css'
import './colour-polish.css'
import './home-fit-polish.css'
import './mobile-layout-reset.css'
import './desktop-chat-rail.css'
import './chat-experience.css'

installAuthBootResilience()
installUiMode()
const paidFeaturesEnabled = canUsePaidFeatures()

function isStandaloneWavesHost() {
  if (typeof window === 'undefined') return false
  return ['wavowaves.lol', 'www.wavowaves.lol'].includes(window.location.hostname)
}

function ChristmasBanner() {
  const [active, setActive] = useState(() => Date.now() < Date.parse('2026-12-27T00:00:00+08:00'))
  useEffect(() => {
    const timer = setInterval(() => setActive(Date.now() < Date.parse('2026-12-27T00:00:00+08:00')), 1000)
    return () => clearInterval(timer)
  }, [])
  if (isNativeApp || !active) return null
  return <div role="region" aria-label="Christmas offer" style={{position:'fixed',top:0,left:0,right:0,zIndex:10000,minHeight:26,boxSizing:'border-box',padding:'4px 10px',background:'#174832',color:'#fff',fontSize:12,lineHeight:'18px',textAlign:'center'}}>
    🎄 <b>Christmas sale: 25% off your first month</b> · New paying customers · Ends 26 Dec · <a href="/profile" style={{color:'#fff',textDecoration:'underline'}}>View plans</a> · <a href="/gift" style={{color:'#fff',textDecoration:'underline'}}>Gift Wavo</a>
  </div>
}

function WavoApp() {
  return (
    <>
      <App />
      <AccountRecoveryEnhancement />
      {paidFeaturesEnabled && <PremiumProEnhancement />}
      {paidFeaturesEnabled && <PlusPlanEnhancement />}
      {paidFeaturesEnabled && <BlackPlanEnhancement />}
      {paidFeaturesEnabled && <NativeStoreKitBridge />}
      <NativeReviewHardening />
      <NativeContentSafety />
      {paidFeaturesEnabled && <PlanComparison />}
      {paidFeaturesEnabled && <PremiumCosmeticsEnhancement />}
      {paidFeaturesEnabled && <SubscriptionManagement />}
      <ProfileSupportEnhancement />
      <AccountDeletion />
      <PersonalizedCore />
      <NotificationSetup />
      <UiEnhancements />
      <ColourPolish />
      <GroupMemberManager />
      <ChatMotionCalls />
      <CallTimeoutGuard />
      <CallQualityOverlay />
      <CallContinuityBridge />
      <DropInVoice />
      <GroupVideoCalls />
      <WavoTogether />
      <Phase3Hub />
      <PeopleDashboard />
      <SmartMessageActions />
      <SpotifyPresenceCoordinator />
      <LiveActivityCoordinator />
      <UsernameSettings />
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isConfigured ? (
      isStandaloneWavesHost() ? (
        <VideoWavesPage />
      ) : (
      <BrowserRouter>
        <PublicPageMetadata />
        <ChristmasBanner />
        <CallKitCoordinator />
        {!isNativeApp && <EmployeeWorkTracking />}
        <Routes>
          <Route path="/waves" element={<VideoWavesPage />} />
          <Route path="/waves/video" element={<VideoWavesPage />} />
          {!isNativeApp && <Route path="/gift" element={<GiftWavo />} />}
          <Route path="/support" element={<SupportPage />} />
          <Route path="/admin" element={<AdminRoute />} />
          <Route path="*" element={<WavoApp />} />
        </Routes>
        <Analytics />
      </BrowserRouter>
      )
    ) : (
      <ConfigError />
    )}
    <Analytics />
  </StrictMode>,
)
