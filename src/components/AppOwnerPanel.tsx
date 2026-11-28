import React, { useEffect, useMemo, useRef, useState } from 'react';
import { auth, isAdminEmail, PRIMARY_OWNER_MOBILE } from '../firebaseConfig';
import { pickLocalized, t, tr } from '../i18n';
import { decodeUpiQrFromFile } from '../utils/qrScannerLink';
import { compressMediaForCloud } from '../utils/imageCompress';
import { PanelSignInGate } from './PanelSignInGate';
import {
  createCouponFirestore,
  createDeliveryAppFirestore,
  deleteCouponFirestore,
  deleteDeliveryAppFirestore,
  deleteOfferFirestore,
  deleteShopCascadeFirestore,
  deleteSupportOfficerFirestore,
  exportFullCloudBackupJson,
  getAppOwnerSecret,
  hasPasswordProviderLinked,
  inviteEmployeeByEmailFirestore,
  listAllUsersAdminFirestore,
  listRoleInvitesAdminFirestore,
  restoreCloudBackupJson,
  saveAppConfig,
  saveOrUpdateAccountPassword,
  signInWithGoogleAccount,
  toggleCouponFirestore,
  updateDeliveryAppFirestore,
  updateMyProfile,
  updateOfferStatusFirestore,
  updateShopFirestore,
  updateUserRoleOrPinAdminFirestore,
} from '../services/firestoreDb';
import {
  fetchRazorpayKeyStatus,
  testRazorpayCredentials,
  type RazorpayKeyMethodsStatus,
} from '../utils/razorpayCheckout';
import type {
  AppConfig,
  Coupon,
  DeliveryAppLink,
  HighlightOffer,
  Language,
  Order,
  PaymentGatewayMode,
  RoleInvite,
  Shop,
  SupportOfficer,
  UserProfile,
  UserRole,
} from '../types';
import {
  ShieldCheck,
  Store,
  Sparkles,
  ExternalLink,
  UserPlus,
  CheckCircle2,
  Ban,
  IndianRupee,
  Eye,
  EyeOff,
  Phone,
  Briefcase,
  Trash2,
  CreditCard,
  QrCode,
  FileText,
  Pill,
  Download,
  Upload,
  TicketPercent,
  Database,
  RefreshCw,
  Mail,
  Lock,
} from 'lucide-react';

interface AppOwnerPanelProps {
  language: Language;
  user: UserProfile;
  config: AppConfig;
  shops: Shop[];
  offers: HighlightOffer[];
  deliveryApps: DeliveryAppLink[];
  coupons: Coupon[];
  orders: Order[];
  supportOfficers: SupportOfficer[];
  unlocked?: boolean;
  onUnlockChange?: (unlocked: boolean, verifiedUid?: string) => void;
  onBack: () => void;
}

export const AppOwnerPanel: React.FC<AppOwnerPanelProps> = ({
  language,
  user,
  config,
  shops,
  offers,
  deliveryApps,
  coupons,
  orders,
  supportOfficers,
  unlocked,
  onUnlockChange,
  onBack,
}) => {
  const isAuthorized = Boolean(
    auth.currentUser?.emailVerified && isAdminEmail(auth.currentUser?.email || user.email)
  );
  const [localUnlocked, setLocalUnlocked] = useState(false);
  const panelUnlocked = unlocked !== undefined ? unlocked : localUnlocked;
  const setPanelUnlocked = (next: boolean, verifiedUid?: string) => {
    setLocalUnlocked(next);
    onUnlockChange?.(next, verifiedUid);
  };
  const [showPwdEditor, setShowPwdEditor] = useState(false);

  const [tab, setTab] = useState<'shops' | 'fees' | 'offers_apps' | 'employees' | 'backup'>('shops');
  const [notice, setNotice] = useState('');
  const [authError, setAuthError] = useState('');
  const [confirmDeleteShopId, setConfirmDeleteShopId] = useState<string | null>(null);
  const [deletingShopId, setDeletingShopId] = useState<string | null>(null);

  // Admin Users & Role Invites (for Employees tab)
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [roleInvites, setRoleInvites] = useState<RoleInvite[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);

  // First Page & Fee Config Form
  const [heroImageUrl, setHeroImageUrl] = useState(config.heroImageUrl || '');
  const [heroTagline, setHeroTagline] = useState(
    pickLocalized(config.heroTaglineI18n, config.heroTagline, language)
  );
  const [heroDescription, setHeroDescription] = useState(
    pickLocalized(config.heroDescriptionI18n, config.heroDescription, language)
  );
  const [heroHighlight1, setHeroHighlight1] = useState(
    pickLocalized(config.heroHighlight1I18n, config.heroHighlight1, language)
  );
  const [heroHighlight2, setHeroHighlight2] = useState(
    pickLocalized(config.heroHighlight2I18n, config.heroHighlight2, language)
  );
  const [medicineEnabled, setMedicineEnabled] = useState<boolean>(config.medicineEnabled !== false);
  const [medicineToggling, setMedicineToggling] = useState(false);
  const [heroSaving, setHeroSaving] = useState(false);
  const [heroNotice, setHeroNotice] = useState('');
  const [heroError, setHeroError] = useState('');
  const [feesSaving, setFeesSaving] = useState(false);
  const [feesNotice, setFeesNotice] = useState('');
  const [feesError, setFeesError] = useState('');
  const [gatewaySaving, setGatewaySaving] = useState(false);
  const [gatewayNotice, setGatewayNotice] = useState('');
  const [gatewayError, setGatewayError] = useState('');
  const [upiSaving, setUpiSaving] = useState(false);
  const [upiNotice, setUpiNotice] = useState('');
  const [upiError, setUpiError] = useState('');

  const dirtyConfigRef = useRef(false);
  const dirtyHeroTextRef = useRef(false);

  const [regFee, setRegFee] = useState(config.shopRegistrationFee);
  const [boostFee, setBoostFee] = useState(config.offerBoostFee);
  const [ownerPaymentGateway, setOwnerPaymentGateway] = useState<PaymentGatewayMode>(
    config.ownerPaymentGateway || 'both'
  );
  const [razorpayKeyId, setRazorpayKeyId] = useState(config.razorpayKeyId || 'rzp_test_U3cadN4KfINFOQ');
  const [razorpayKeySecret, setRazorpayKeySecret] = useState('');
  const [showRzpSecret, setShowRzpSecret] = useState(false);
  const [ownerUpiId, setOwnerUpiId] = useState(config.ownerUpiId || 'acarts.owner@okicici');
  const [ownerQrUrl, setOwnerQrUrl] = useState(config.ownerQrUrl || '');
  const [ownerPayeeName, setOwnerPayeeName] = useState(config.ownerPayeeName || 'Acarts Official');
  const [ownerPhonePeNumber, setOwnerPhonePeNumber] = useState(config.ownerPhonePeNumber || '');
  const [ownerMerchantCode, setOwnerMerchantCode] = useState(config.ownerMerchantCode || '');
  const [ownerDocumentType, setOwnerDocumentType] = useState(config.ownerDocumentType || 'PhonePe Business MID');
  const [ownerDocumentNumber, setOwnerDocumentNumber] = useState(config.ownerDocumentNumber || '');
  const [ownerQrLinkStatus, setOwnerQrLinkStatus] = useState('');
  const [ownerNote, setOwnerNote] = useState(config.ownerPaymentNote || '');
  const [rzpStatus, setRzpStatus] = useState<RazorpayKeyMethodsStatus>({
    checked: false,
    upiEnabled: false,
    gpayEnabled: false,
    cardEnabled: false,
  });
  const [rzpTesting, setRzpTesting] = useState(false);
  const [rzpTestResult, setRzpTestResult] = useState<{ ok: boolean; msg: string } | null>(null);

  // Invite Employee by Email Form
  const [empEmail, setEmpEmail] = useState('');
  const [empName, setEmpName] = useState('');
  const [empPinCode, setEmpPinCode] = useState('');
  const [empAreaName, setEmpAreaName] = useState('');
  const [empProfession, setEmpProfession] = useState('Field Officer & Customer Care');
  const [empContactNumber, setEmpContactNumber] = useState('');
  const [invitingEmp, setInvitingEmp] = useState(false);

  // Inline User Role/PIN Edit + Search
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserRole, setEditUserRole] = useState<UserRole>('employee');
  const [editUserPin, setEditUserPin] = useState('');
  const [editUserArea, setEditUserArea] = useState('');
  const [editUserProf, setEditUserProf] = useState('');
  const [editUserContact, setEditUserContact] = useState('');
  const [editUserMobile, setEditUserMobile] = useState('');

  // App Owner Mobile + Password Activation Card State
  const [ownerPwdInput, setOwnerPwdInput] = useState('');
  const [ownerPwdSaving, setOwnerPwdSaving] = useState(false);
  const [ownerPwdLinked, setOwnerPwdLinked] = useState(() =>
    hasPasswordProviderLinked(auth.currentUser)
  );

  // Add Delivery App Link Form
  const [appName, setAppName] = useState('');
  const [appCat, setAppCat] = useState<'delivery' | 'medicine' | 'food'>('delivery');
  const [appDesc, setAppDesc] = useState('');
  const [appUrl, setAppUrl] = useState('');

  // Global Platform Promo Coupon Form
  const [globalCode, setGlobalCode] = useState('');
  const [globalTitle, setGlobalTitle] = useState('');
  const [globalType, setGlobalType] = useState<'percent' | 'flat'>('percent');
  const [globalVal, setGlobalVal] = useState('15');
  const [globalMin, setGlobalMin] = useState('299');
  const [globalMax, setGlobalMax] = useState('150');

  const [mediaUploading, setMediaUploading] = useState<false | 'hero' | 'ownerqr'>(false);
  const [backupLoading, setBackupLoading] = useState(false);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const [backupError, setBackupError] = useState('');

  const applyConfigToForm = (cfg: AppConfig) => {
    setHeroImageUrl(cfg.heroImageUrl || '');
    setHeroTagline(pickLocalized(cfg.heroTaglineI18n, cfg.heroTagline, language));
    setHeroDescription(pickLocalized(cfg.heroDescriptionI18n, cfg.heroDescription, language));
    setHeroHighlight1(pickLocalized(cfg.heroHighlight1I18n, cfg.heroHighlight1, language));
    setHeroHighlight2(pickLocalized(cfg.heroHighlight2I18n, cfg.heroHighlight2, language));
    setMedicineEnabled(cfg.medicineEnabled !== false);
    setRegFee(cfg.shopRegistrationFee);
    setBoostFee(cfg.offerBoostFee);
    setOwnerPaymentGateway(cfg.ownerPaymentGateway || 'both');
    setRazorpayKeyId(cfg.razorpayKeyId || 'rzp_test_U3cadN4KfINFOQ');
    setOwnerUpiId(cfg.ownerUpiId || '');
    setOwnerQrUrl(cfg.ownerQrUrl || '');
    setOwnerPayeeName(cfg.ownerPayeeName || 'Acarts Official');
    setOwnerPhonePeNumber(cfg.ownerPhonePeNumber || '');
    setOwnerMerchantCode(cfg.ownerMerchantCode || '');
    setOwnerDocumentType(cfg.ownerDocumentType || 'PhonePe Business MID');
    setOwnerDocumentNumber(cfg.ownerDocumentNumber || '');
    setOwnerNote(cfg.ownerPaymentNote || '');
  };

  useEffect(() => {
    if (!dirtyConfigRef.current) {
      applyConfigToForm(config);
    }
  }, [config, language]);

  const loadDirectory = async () => {
    if (!isAuthorized) return;
    setLoadingDirectory(true);
    try {
      const [usersRes, invitesRes] = await Promise.all([
        listAllUsersAdminFirestore(),
        listRoleInvitesAdminFirestore(),
      ]);
      setAllUsers(usersRes);
      setRoleInvites(invitesRes);
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to load user directory');
    } finally {
      setLoadingDirectory(false);
    }
  };

  useEffect(() => {
    if (isAuthorized && tab === 'employees') {
      void loadDirectory();
    }
  }, [isAuthorized, tab]);

  useEffect(() => {
    const key = razorpayKeyId.trim();
    if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(key)) {
      setRzpStatus({ checked: false, upiEnabled: false, gpayEnabled: false, cardEnabled: false });
      return;
    }
    let active = true;
    fetchRazorpayKeyStatus(key).then((status) => {
      if (active) setRzpStatus(status);
    });
    return () => {
      active = false;
    };
  }, [razorpayKeyId]);

  const globalCoupons = useMemo(
    () => coupons.filter((c) => c.shopId === 'ALL'),
    [coupons]
  );

  const totalRevenue = useMemo(
    () =>
      orders
        .filter((o) => o.orderStatus !== 'Cancelled')
        .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0),
    [orders]
  );

  if (!isAuthorized || !panelUnlocked) {
    return (
      <PanelSignInGate
        mode="app_owner"
        language={language}
        user={user}
        onUnlocked={(verifiedUid) => {
          setOwnerPwdLinked(hasPasswordProviderLinked(auth.currentUser));
          setPanelUnlocked(true, verifiedUid);
        }}
        onBack={onBack}
      />
    );
  }

  const handleHeroImageUpload = async (file: File) => {
    const includeEditedText = dirtyHeroTextRef.current;
    dirtyConfigRef.current = true;
    setMediaUploading('hero');
    setHeroError('');
    setHeroNotice('');
    try {
      const compressed = await compressMediaForCloud(file, {
        maxDim: 1200,
        maxChars: 360000,
      });
      setHeroImageUrl(compressed.dataUrl);
      await saveAppConfig(
        user.id,
        {
          heroImageUrl: compressed.dataUrl,
          ...(includeEditedText
            ? {
                heroTagline,
                heroDescription,
                heroHighlight1,
                heroHighlight2,
                heroTaglineI18n: { [language]: heroTagline },
                heroDescriptionI18n: { [language]: heroDescription },
                heroHighlight1I18n: { [language]: heroHighlight1 },
                heroHighlight2I18n: { [language]: heroHighlight2 },
              }
            : {}),
        },
        config.configRevision || 1
      );
      dirtyConfigRef.current = false;
      dirtyHeroTextRef.current = false;
      setHeroNotice(
        tr(
          language,
          'প্রথম পেজের নতুন ছবি স্থায়ীভাবে সেভ হয়েছে!',
          'New hero banner image uploaded & saved permanently!',
          'पहले पेज की नई फोटो स्थायी रूप से सेव हो गई!'
        )
      );
    } catch (err: any) {
      setHeroError(err?.message || 'Failed to upload hero banner');
    } finally {
      setMediaUploading(false);
    }
  };

  const handleOwnerQrUpload = async (file: File) => {
    dirtyConfigRef.current = true;
    setOwnerQrLinkStatus('');
    setMediaUploading('ownerqr');
    try {
      const decoded = await decodeUpiQrFromFile(file);
      if (decoded?.upiId) {
        setOwnerUpiId(decoded.upiId);
        if (decoded.payeeName) setOwnerPayeeName(decoded.payeeName);
        if (decoded.merchantCode) setOwnerMerchantCode(decoded.merchantCode);
        setOwnerQrLinkStatus(
          tr(
            language,
            `স্ক্যানার অটো-লিঙ্ক হয়েছে: ${decoded.upiId}${decoded.payeeName ? ` (${decoded.payeeName})` : ''}`,
            `Scanner auto-linked: ${decoded.upiId}${decoded.payeeName ? ` (${decoded.payeeName})` : ''}`,
            `स्कैनर ऑटो-लिंक हुआ: ${decoded.upiId}`
          )
        );
      } else {
        setOwnerQrLinkStatus(
          tr(language, 'QR ছবি যুক্ত হয়েছে। নিচের তথ্য যাচাই করে সেভ করুন।', 'QR image attached. Verify fields & click Save.', 'QR अपलोड हुआ।')
        );
      }
      const compressed = await compressMediaForCloud(file, {
        preserveCrisp: true,
        maxDim: 960,
        maxChars: 360000,
      });
      setOwnerQrUrl(compressed.dataUrl);
    } catch (err: any) {
      setUpiError(err?.message || 'Failed to process QR');
    } finally {
      setMediaUploading(false);
    }
  };

  const handleToggleMedicine = async () => {
    const nextValue = !medicineEnabled;
    setMedicineToggling(true);
    setNotice('');
    setAuthError('');
    try {
      await saveAppConfig(user.id, { medicineEnabled: nextValue }, config.configRevision || 1);
      setMedicineEnabled(nextValue);
      setNotice(
        nextValue
          ? tr(language, 'ওষুধ, ফার্মেসি ও ক্লিনিক চালু করা হয়েছে!', 'Medicine, Pharmacy & Clinic ENABLED globally!', 'दवा और क्लिनिक चालू!')
          : tr(language, 'ওষুধ, ফার্মেসি ও ক্লিনিক হাইড করা হয়েছে!', 'Medicine, Pharmacy & Clinic HIDDEN globally!', 'दवा और क्लिनिक छिपाए गए!')
      );
    } catch (err: any) {
      setAuthError(err?.message || 'Toggle failed');
    } finally {
      setMedicineToggling(false);
    }
  };

  const handleSaveHeroOnly = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setHeroSaving(true);
    setHeroNotice('');
    setHeroError('');
    try {
      await saveAppConfig(
        user.id,
        {
          heroImageUrl,
          heroTagline,
          heroDescription,
          heroHighlight1,
          heroHighlight2,
          heroTaglineI18n: { [language]: heroTagline },
          heroDescriptionI18n: { [language]: heroDescription },
          heroHighlight1I18n: { [language]: heroHighlight1 },
          heroHighlight2I18n: { [language]: heroHighlight2 },
        },
        config.configRevision || 1
      );
      dirtyConfigRef.current = false;
      dirtyHeroTextRef.current = false;
      setHeroNotice(
        tr(
          language,
          'প্রথম পেজের ছবি ও লেখা Cloud Firestore-এ স্থায়ীভাবে সেভ হয়েছে!',
          'First-page image & copy saved permanently to Cloud Firestore!',
          'पहले पेज की फोटो और टेक्स्ट स्थायी रूप से सेव हो गए!'
        )
      );
    } catch (err: any) {
      setHeroError(err?.message || 'Failed to save hero copy');
    } finally {
      setHeroSaving(false);
    }
  };

  const handleSaveFeesOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeesSaving(true);
    setFeesNotice('');
    setFeesError('');
    try {
      await saveAppConfig(
        user.id,
        {
          shopRegistrationFee: Number(regFee),
          offerBoostFee: Number(boostFee),
        },
        config.configRevision || 1
      );
      dirtyConfigRef.current = false;
      setFeesNotice(tr(language, 'প্ল্যাটফর্ম ফি স্থায়ীভাবে সেভ হয়েছে!', 'Platform fees saved permanently!', 'प्लेटफॉर्म शुल्क स्थायी रूप से सेव हो गया!'));
    } catch (err: any) {
      setFeesError(err?.message || 'Failed to save fees');
    } finally {
      setFeesSaving(false);
    }
  };

  const handleTestRazorpayKey = async () => {
    setRzpTesting(true);
    setRzpTestResult(null);
    setGatewayError('');
    try {
      let secretToUse = razorpayKeySecret.trim();
      if (!secretToUse && config.razorpaySecretConfigured) {
        secretToUse = await getAppOwnerSecret();
      }
      const res = await testRazorpayCredentials({
        scope: 'app_owner',
        keyId: razorpayKeyId.trim(),
        keySecret: secretToUse || undefined,
      });
      const activeMethods = [
        res.methods.card ? 'Card' : '',
        res.methods.netbanking ? 'NetBanking' : '',
        res.methods.upi ? 'UPI' : '',
      ]
        .filter(Boolean)
        .join(', ');
      setRzpTestResult({
        ok: true,
        msg: `Verified ${res.mode.toUpperCase()} Key! Active methods: ${activeMethods || 'Card, NetBanking, UPI'}`,
      });
    } catch (err: any) {
      setRzpTestResult({ ok: false, msg: err?.message || 'Razorpay test failed.' });
    } finally {
      setRzpTesting(false);
    }
  };

  const handleSavePaymentGatewayOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    setGatewaySaving(true);
    setGatewayNotice('');
    setGatewayError('');
    try {
      await saveAppConfig(
        user.id,
        {
          ownerPaymentGateway,
          razorpayKeyId: razorpayKeyId.trim(),
          ...(razorpayKeySecret.trim() ? { razorpayKeySecret: razorpayKeySecret.trim() } : {}),
          ownerPaymentNote: ownerNote,
        },
        config.configRevision || 1
      );
      dirtyConfigRef.current = false;
      setRazorpayKeySecret('');
      setGatewayNotice(
        tr(
          language,
          'পেমেন্ট গেটওয়ে ও Razorpay সেটিংস স্থায়ীভাবে সেভ হয়েছে!',
          'Payment gateway & Razorpay settings saved permanently!',
          'पेमेंट गेटवे और Razorpay सेटिंग्स स्थायी रूप से सेव हो गईं!'
        )
      );
    } catch (err: any) {
      setGatewayError(err?.message || 'Failed to save payment gateway settings');
    } finally {
      setGatewaySaving(false);
    }
  };

  const handleSaveUpiQrOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpiSaving(true);
    setUpiNotice('');
    setUpiError('');
    try {
      await saveAppConfig(
        user.id,
        {
          ownerUpiId: ownerUpiId.trim(),
          ownerQrUrl,
          ownerPayeeName: ownerPayeeName.trim(),
          ownerPhonePeNumber,
          ownerMerchantCode,
          ownerDocumentType,
          ownerDocumentNumber: ownerDocumentNumber.trim(),
        },
        config.configRevision || 1
      );
      dirtyConfigRef.current = false;
      setUpiNotice(
        tr(
          language,
          'App Owner UPI ID ও QR স্ক্যানার স্থায়ীভাবে সেভ হয়েছে!',
          'Direct UPI & QR scanner settings saved permanently!',
          'Direct UPI और QR स्कैनर सेटिंग्स स्थायी रूप से सेव हो गईं!'
        )
      );
    } catch (err: any) {
      setUpiError(err?.message || 'Failed to save UPI/QR settings');
    } finally {
      setUpiSaving(false);
    }
  };

  const handleUpdateShop = async (
    sh: Shop,
    updates: { approvalStatus?: Shop['approvalStatus']; registrationFeePaid?: boolean }
  ) => {
    setAuthError('');
    try {
      await updateShopFirestore(sh.id, sh.ownerUserId, updates);
    } catch (err: any) {
      setAuthError(err?.message || 'Shop update failed');
    }
  };

  const handleDeleteShop = async (shopId: string, shopName: string) => {
    setDeletingShopId(shopId);
    setNotice('');
    setAuthError('');
    try {
      await deleteShopCascadeFirestore(shopId);
      setConfirmDeleteShopId(null);
      setNotice(
        tr(
          language,
          `"${shopName}" এবং এর সমস্ত প্রোডাক্ট/অফার স্থায়ীভাবে মুছে ফেলা হয়েছে।`,
          `"${shopName}" and all associated products, offers & coupons deleted.`,
          `"${shopName}" और उसका डेटा स्थायी रूप से हटाया गया।`
        )
      );
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to delete shop');
    } finally {
      setDeletingShopId(null);
    }
  };

  const handleInviteEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice('');
    setAuthError('');
    setInvitingEmp(true);
    try {
      await inviteEmployeeByEmailFirestore(user.id, {
        email: empEmail,
        name: empName,
        pinCode: empPinCode,
        areaName: empAreaName,
        profession: empProfession,
        contactNumber: empContactNumber,
      });
      setEmpEmail('');
      setEmpName('');
      setEmpPinCode('');
      setEmpAreaName('');
      setEmpContactNumber('');
      setNotice(
        tr(
          language,
          'Google ইমেইল কর্মচারী আমন্ত্রণ ও সাপোর্ট ডিরেক্টরি স্থায়ীভাবে সেভ হয়েছে!',
          'Employee Google email invite & support directory saved permanently!',
          'कर्मचारी ईमेल आमंत्रण स्थायी रूप से सेव हो गया!'
        )
      );
      await loadDirectory();
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to create invite');
    } finally {
      setInvitingEmp(false);
    }
  };

  const handleUpdateUserRole = async (e: React.FormEvent, targetUser: UserProfile) => {
    e.preventDefault();
    setNotice('');
    setAuthError('');
    try {
      await updateUserRoleOrPinAdminFirestore(targetUser, {
        role: editUserRole,
        pinCode: editUserPin.replace(/\D/g, '').slice(0, 6) || targetUser.pinCode,
        areaName: editUserArea.trim() || targetUser.areaName,
        profession: editUserProf.trim() || undefined,
        contactNumber: editUserContact.trim() || undefined,
        ...(editUserMobile.replace(/\D/g, '').length === 10
          ? { mobile: editUserMobile.replace(/\D/g, '').slice(-10) }
          : {}),
      });
      setEditingUserId(null);
      setNotice(
        tr(
          language,
          `${targetUser.name}-এর রোল (${editUserRole}) ও PIN আপডেট হয়েছে!`,
          `Updated ${targetUser.name}'s role (${editUserRole}) & PIN permanently!`,
          `${targetUser.name} की भूमिका और PIN अपडेट हो गई!`
        )
      );
      await loadDirectory();
    } catch (err: any) {
      setAuthError(err?.message || 'Role update failed');
    }
  };

  const handleAddDeliveryApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      await createDeliveryAppFirestore({
        name: appName.trim(),
        category: appCat,
        description: appDesc.trim(),
        url: appUrl.trim(),
        accentColor: appCat === 'medicine' ? '#0d9488' : appCat === 'food' ? '#e11d48' : '#1d4ed8',
        isActive: true,
      });
      setAppName('');
      setAppDesc('');
      setAppUrl('');
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to add delivery app');
    }
  };

  const handleAddGlobalCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const code = globalCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (code.length < 3) return;
    try {
      await createCouponFirestore({
        code,
        shopId: 'ALL',
        ownerUid: user.id,
        title: globalTitle.trim() || `${code} Platform Offer`,
        discountType: globalType,
        discountValue: Math.max(1, Number(globalVal) || 10),
        minOrderAmount: Math.max(0, Number(globalMin) || 0),
        maxDiscount: globalType === 'percent' ? Math.max(10, Number(globalMax) || 150) : undefined,
        isActive: true,
      });
      setGlobalCode('');
      setGlobalTitle('');
      setNotice(`Platform coupon ${code} active!`);
    } catch (err: any) {
      setAuthError(err?.message || 'Coupon creation failed');
    }
  };

  const handleExportBackup = async () => {
    setBackupLoading(true);
    setBackupNotice('');
    setBackupError('');
    try {
      const snapshot = await exportFullCloudBackupJson();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mcart-cloud-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupNotice(
        tr(
          language,
          'সমস্ত দোকান, প্রোডাক্ট, অর্ডার, অফার ও সেটিংস ব্যাকআপ ফাইল ডাউনলোড হয়েছে!',
          'Full Cloud Firestore backup downloaded (.json)!',
          'पूरा क्लाउड बैकअप डाउनलोड हो गया (.json)!'
        )
      );
    } catch (err: any) {
      setBackupError(err?.message || 'Backup export failed');
    } finally {
      setBackupLoading(false);
    }
  };

  const handleRestoreBackup = async (file: File) => {
    setRestoreLoading(true);
    setBackupNotice('');
    setBackupError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await restoreCloudBackupJson(user.id, parsed);
      setBackupNotice(
        tr(
          language,
          `রিস্টোর সফল হয়েছে: ${res.counts.shops} দোকান, ${res.counts.products} প্রোডাক্ট, ${res.counts.offers} অফার!`,
          `Restored cleanly: ${res.counts.shops} shops, ${res.counts.products} products, ${res.counts.offers} offers!`,
          `रीस्टोर सफल: ${res.counts.shops} दुकानें, ${res.counts.products} उत्पाद!`
        )
      );
    } catch (err: any) {
      setBackupError(err?.message || 'Backup restore failed');
    } finally {
      setRestoreLoading(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline mb-2 cursor-pointer"
          >
            ← {t(language, 'backToHome')}
          </button>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-blue-700 dark:text-blue-400" />
            <span>{t(language, 'appOwnerMenu')}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {tr(
              language,
              `Cloud Firestore স্থায়ী ডাটাবেসে সংযুক্ত · অ্যাডমিন: ${user.email || user.name}`,
              `Connected to permanent Cloud Firestore · Admin: ${user.email || user.name}`,
              `स्थायी Cloud Firestore से जुड़ा · एडमिन: ${user.email || user.name}`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={medicineToggling}
            onClick={handleToggleMedicine}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl cursor-pointer disabled:opacity-50 ${
              medicineEnabled
                ? 'bg-amber-700 hover:bg-amber-800 text-white'
                : 'bg-emerald-700 hover:bg-emerald-800 text-white'
            }`}
          >
            <Pill className="w-4 h-4" />
            <span>
              {medicineToggling
                ? '...'
                : medicineEnabled
                  ? tr(language, 'ওষুধ ও ক্লিনিক হাইড করুন (OFF)', 'Hide Medicine & Clinic (OFF)', 'दवा व क्लिनिक छिपाएं (OFF)')
                  : tr(language, 'ওষুধ ও ক্লিনিক চালু করুন (ON)', 'Enable Medicine & Clinic (ON)', 'दवा व क्लिनिक चालू करें (ON)')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowPwdEditor((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200 rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{tr(language, 'পাসওয়ার্ড সেট/বদলান', 'Set/Change Password', 'पासवर्ड बदलें')}</span>
          </button>
          <button
            type="button"
            onClick={() => setPanelUnlocked(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{tr(language, 'প্যানেল লক করুন', 'Lock Panel', 'लॉक करें')}</span>
          </button>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {tr(language, 'মোট দোকান', 'Total Shops', 'कुल दुकानें')}
          </p>
          <p className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {shops.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {tr(language, 'অনুমোদন বাকি', 'Pending Approval', 'लंबित अनुमोदन')}
          </p>
          <p className="text-2xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
            {shops.filter((s) => s.approvalStatus === 'pending').length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {tr(language, 'মোট অর্ডার', 'Total Orders', 'कुल ऑर्डर')}
          </p>
          <p className="text-2xl font-black font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
            {orders.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {tr(language, 'মোট বিক্রি', 'Gross Order Volume', 'कुल बिक्री')}
          </p>
          <p className="text-2xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            ₹{totalRevenue.toLocaleString()}
          </p>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {authError && (
        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
          {authError}
        </div>
      )}

      {/* Authorized App Owner Mobile + Password Quick Setup */}
      {(!ownerPwdLinked || showPwdEditor) && (
        <div className="bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-bold text-blue-900 dark:text-blue-200">
              {tr(
                language,
                `App Owner মোবাইল (${user.mobile || PRIMARY_OWNER_MOBILE}) + পাসওয়ার্ড লগইন সক্রিয় করুন`,
                `Activate App Owner Mobile (${user.mobile || PRIMARY_OWNER_MOBILE}) + Password Login`,
                `App Owner मोबाइल (${user.mobile || PRIMARY_OWNER_MOBILE}) + पासवर्ड लॉगिन सक्रिय करें`
              )}
            </p>
            <p className="text-[11px] text-blue-800/80 dark:text-blue-300/80">
              {tr(
                language,
                'একবার আপনার পছন্দের পাসওয়ার্ড এখানে সেভ করলে Google ছাড়াও মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে App Owner প্যানেলে ঢুকতে পারবেন।',
                'Save your chosen login password once so you can sign in via Mobile No + Password as well as Google Sign-In.',
                'एक बार अपना पासवर्ड यहाँ सेव करने पर आप मोबाइल नंबर + पासवर्ड से भी लॉगिन कर सकेंगे।'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="password"
              value={ownerPwdInput}
              onChange={(e) => setOwnerPwdInput(e.target.value)}
              placeholder={tr(language, 'নতুন পাসওয়ার্ড', 'New Password (min 6)', 'नया पासवर्ड')}
              className="px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded-xl w-44"
            />
            <button
              type="button"
              disabled={ownerPwdSaving || ownerPwdInput.length < 6}
              onClick={async () => {
                setAuthError('');
                setNotice('');
                setOwnerPwdSaving(true);
                try {
                  if (!user.mobile && auth.currentUser?.email?.toLowerCase() === 'ownerayan7@gmail.com') {
                    await updateMyProfile(user.id, { mobile: PRIMARY_OWNER_MOBILE });
                  }
                  await saveOrUpdateAccountPassword(ownerPwdInput);
                  setOwnerPwdLinked(true);
                  setOwnerPwdInput('');
                  setNotice(
                    tr(
                      language,
                      `মোবাইল (${user.mobile || PRIMARY_OWNER_MOBILE}) ও পাসওয়ার্ড স্থায়ীভাবে সেভ হয়েছে!`,
                      `Mobile (${user.mobile || PRIMARY_OWNER_MOBILE}) & password saved permanently!`,
                      `मोबाइल और पासवर्ड स्थायी रूप से सेव हो गए!`
                    )
                  );
                } catch (err: any) {
                  setAuthError(err?.message || 'Failed to save password');
                } finally {
                  setOwnerPwdSaving(false);
                }
              }}
              className="px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
            >
              {ownerPwdSaving ? '...' : tr(language, 'সেভ করুন', 'Activate', 'सेव करें')}
            </button>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex overflow-x-auto sm:flex-wrap gap-2 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
        {(
          [
            {
              id: 'shops',
              label: tr(language, `দোকানদার ও অনুমতি (${shops.length})`, `Shops & Approval (${shops.length})`, `दुकानें (${shops.length})`),
              icon: Store,
            },
            {
              id: 'fees',
              label: tr(language, 'ব্র্যান্ডিং, প্রথম পেজ ও পেমেন্ট', 'Branding, Hero & Payments', 'ब्रांडिंग, हीरो व पेमेंट'),
              icon: IndianRupee,
            },
            {
              id: 'offers_apps',
              label: tr(language, 'অফার, কুপন ও অ্যাপ হাব', 'Offers, Coupons & Apps', 'ऑफ़र, कूपन व ऐप्स'),
              icon: Sparkles,
            },
            {
              id: 'employees',
              label: tr(language, 'কর্মচারী ও ইউজার ম্যানেজমেন্ট', 'Team & Users Directory', 'टीम और उपयोगकर्ता'),
              icon: UserPlus,
            },
            {
              id: 'backup',
              label: tr(language, 'ব্যাকআপ ও রিস্টোর', 'Cloud Backup / Restore', 'बैकअप व रीस्टोर'),
              icon: Database,
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-slate-900 dark:bg-blue-600 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Shop Approval & Deletion */}
      {tab === 'shops' && (
        <div className="space-y-3">
          {shops.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {tr(language, 'এখনো কোনো দোকানদার রেজিস্টার করেনি।', 'No registered shops yet.', 'अभी तक कोई दुकान पंजीकृत नहीं है।')}
            </div>
          ) : (
            shops.map((sh) => (
              <div
                key={sh.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-bold text-blue-700 dark:text-blue-400">PIN {sh.pinCode}</span>
                    <span>·</span>
                    <span>{t(language, sh.category)}</span>
                    <span>·</span>
                    <span>{sh.onboardingBy}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {pickLocalized(sh.nameI18n, sh.name, language)}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {sh.address} · <span className="font-mono">{sh.phone}</span> · UPI:{' '}
                    <span className="font-mono">{sh.upiId || '—'}</span>
                    {sh.registrationPaymentRef ? ` · Fee Ref: ${sh.registrationPaymentRef}` : ''}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span
                      className={`px-2 py-0.5 text-[11px] font-bold rounded-md border ${
                        sh.registrationFeePaid
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200'
                          : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200'
                      }`}
                    >
                      ₹{sh.registrationFeeAmount}: {sh.registrationFeePaid ? 'PAID' : 'UNPAID'}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-bold rounded-md border ${
                        sh.approvalStatus === 'approved'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200'
                          : sh.approvalStatus === 'suspended'
                            ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200'
                      }`}
                    >
                      {sh.approvalStatus.toUpperCase()}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => handleUpdateShop(sh, { registrationFeePaid: !sh.registrationFeePaid })}
                    className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                  >
                    {sh.registrationFeePaid
                      ? tr(language, 'অপরিশোধিত', 'Mark Unpaid', 'अवैतनिक')
                      : tr(language, 'ফি পরিশোধিত', 'Mark Fee Paid', 'शुल्क प्राप्त')}
                  </button>
                  {sh.approvalStatus !== 'approved' && (
                    <button
                      type="button"
                      onClick={() => handleUpdateShop(sh, { approvalStatus: 'approved', registrationFeePaid: true })}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{tr(language, 'ভেরিফাই ও অনুমতি দিন', 'Approve & Grant Permission', 'स्वीकृत करें')}</span>
                    </button>
                  )}
                  {sh.approvalStatus !== 'suspended' && (
                    <button
                      type="button"
                      onClick={() => handleUpdateShop(sh, { approvalStatus: 'suspended' })}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>{tr(language, 'সাসপেন্ড', 'Suspend', 'निलंबित करें')}</span>
                    </button>
                  )}

                  {confirmDeleteShopId === sh.id ? (
                    <div className="inline-flex items-center gap-1.5 bg-red-50 dark:bg-red-950/60 border border-red-200 rounded-lg px-2 py-1">
                      <button
                        type="button"
                        disabled={deletingShopId === sh.id}
                        onClick={() => handleDeleteShop(sh.id, sh.name)}
                        className="px-2.5 py-1 text-[11px] font-bold text-white bg-red-600 rounded cursor-pointer"
                      >
                        {deletingShopId === sh.id ? '...' : tr(language, 'হ্যাঁ, মুছে ফেলুন', 'Confirm Delete', 'हाँ, हटाएं')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteShopId(null)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white dark:bg-slate-800 rounded border cursor-pointer"
                      >
                        {tr(language, 'বাতিল', 'Cancel', 'रद्द करें')}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteShopId(sh.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{tr(language, 'মুছে ফেলুন', 'Delete', 'हटाएं')}</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Tab 2: Branding, First Page, Fees & Payment Gateway */}
      {tab === 'fees' && (
        <div className="space-y-6 max-w-3xl">
          {/* Card 1: Hero Branding */}
          <form
            onSubmit={handleSaveHeroOnly}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {tr(language, '১. প্রথম পেজের ছবি ও বিবরণ পরিবর্তন', '1. First-Page Hero Customization (Permanent Cloud Save)', '1. पहला पेज कस्टमाइज़ेशन')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                type="text"
                value={config.appName && config.appName !== 'Mcart' ? config.appName : 'Acarts'}
                disabled
                readOnly
                className="w-full px-3.5 py-2.5 text-sm font-bold bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="text"
                required
                value={heroTagline}
                onChange={(e) => {
                  dirtyConfigRef.current = true;
                  dirtyHeroTextRef.current = true;
                  setHeroTagline(e.target.value);
                }}
                placeholder={tr(language, 'প্রথম পেজের মূল শিরোনাম', 'First-Page Headline', 'मुख्य शीर्षक')}
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <textarea
              rows={3}
              required
              value={heroDescription}
              onChange={(e) => {
                dirtyConfigRef.current = true;
                dirtyHeroTextRef.current = true;
                setHeroDescription(e.target.value);
              }}
              placeholder={tr(language, 'বিবরণ লিখুন', 'Hero description', 'विवरण')}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                type="text"
                value={heroHighlight1}
                onChange={(e) => {
                  dirtyConfigRef.current = true;
                  dirtyHeroTextRef.current = true;
                  setHeroHighlight1(e.target.value);
                }}
                placeholder="Highlight 1"
                className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="text"
                value={heroHighlight2}
                onChange={(e) => {
                  dirtyConfigRef.current = true;
                  dirtyHeroTextRef.current = true;
                  setHeroHighlight2(e.target.value);
                }}
                placeholder="Highlight 2"
                className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
              {heroImageUrl && (
                <img
                  src={heroImageUrl}
                  alt="Hero preview"
                  referrerPolicy="no-referrer"
                  className="w-full max-w-md h-36 object-cover rounded-lg border border-slate-200 dark:border-slate-700"
                />
              )}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleHeroImageUpload(file);
                }}
                className="block w-full text-xs text-slate-600 dark:text-slate-300"
              />
            </div>

            {heroNotice && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{heroNotice}</p>}
            {heroError && <p className="text-xs font-semibold text-red-600 dark:text-red-300">{heroError}</p>}

            <button
              type="submit"
              disabled={heroSaving || mediaUploading === 'hero'}
              className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              {heroSaving ? '...' : tr(language, 'প্রথম পেজ সেভ করুন', 'Save First-Page Settings', 'पहला पेज सेव करें')}
            </button>
          </form>

          {/* Card 2: Fees */}
          <form
            onSubmit={handleSaveFeesOnly}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {tr(language, '২. প্ল্যাটফর্ম ফি সেটিংস', '2. Platform Fees Settings', '2. प्लेटफॉर्म शुल्क सेटिंग्स')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {tr(language, 'দোকান রেজিস্ট্রেশন ফি (₹)', 'Shop Registration Fee (₹)', 'दुकान पंजीकरण शुल्क (₹)')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={regFee}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setRegFee(Number(e.target.value));
                  }}
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {tr(language, 'হাইলাইট অফার বুস্ট ফি (₹)', 'Offer Boost Fee (₹)', 'ऑफर बूस्ट शुल्क (₹)')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={boostFee}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setBoostFee(Number(e.target.value));
                  }}
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            {feesNotice && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{feesNotice}</p>}
            {feesError && <p className="text-xs font-semibold text-red-600 dark:text-red-300">{feesError}</p>}
            <button
              type="submit"
              disabled={feesSaving}
              className="px-5 py-2.5 bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              {feesSaving ? '...' : tr(language, 'ফি সেভ করুন', 'Save Platform Fees', 'शुल्क सेव करें')}
            </button>
          </form>

          {/* Card 3: Payment Gateway & Razorpay */}
          <form
            onSubmit={handleSavePaymentGatewayOnly}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {tr(language, '৩. পেমেন্ট গেটওয়ে ও Razorpay সেটিংস', '3. Active Payment Method & Razorpay Settings', '3. पेमेंट गेटवे और Razorpay सेटिंग्स')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(['both', 'razorpay', 'upi_qr'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    dirtyConfigRef.current = true;
                    setOwnerPaymentGateway(opt);
                  }}
                  className={`p-3 rounded-xl border text-left text-xs font-bold cursor-pointer ${
                    ownerPaymentGateway === opt
                      ? 'bg-blue-700 border-blue-700 text-white'
                      : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {opt === 'both' ? 'Both (Razorpay + UPI)' : opt === 'razorpay' ? 'Razorpay Only' : 'Direct UPI / QR'}
                </button>
              ))}
            </div>

            {(ownerPaymentGateway === 'razorpay' || ownerPaymentGateway === 'both') && (
              <div className="p-4 rounded-xl bg-blue-50/50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={razorpayKeyId}
                    onChange={(e) => {
                      dirtyConfigRef.current = true;
                      setRzpTestResult(null);
                      setRazorpayKeyId(e.target.value);
                    }}
                    placeholder="Razorpay Key ID"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <div className="relative">
                    <input
                      type={showRzpSecret ? 'text' : 'password'}
                      value={razorpayKeySecret}
                      onChange={(e) => {
                        dirtyConfigRef.current = true;
                        setRazorpayKeySecret(e.target.value);
                      }}
                      placeholder={
                        config.razorpaySecretConfigured
                          ? tr(language, 'সেভ করা আছে (বদলাতে চাইলে লিখুন)', 'Saved (enter to update)', 'सेव है (बदलने के लिए लिखें)')
                          : tr(language, 'Razorpay Key Secret (ঐচ্ছিক)', 'Razorpay Key Secret (Optional)', 'Razorpay Key Secret (वैकल्पिक)')
                      }
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRzpSecret((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 cursor-pointer"
                    >
                      {showRzpSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={rzpTesting || !razorpayKeyId.trim()}
                    onClick={handleTestRazorpayKey}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 border border-blue-300 rounded-lg cursor-pointer"
                  >
                    <CreditCard className="w-3.5 h-3.5 text-blue-700" />
                    <span>{rzpTesting ? '...' : tr(language, 'Razorpay Key যাচাই করুন', 'Verify Razorpay Key', 'Razorpay वेरीफाई करें')}</span>
                  </button>
                  {rzpStatus.checked && (
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      UPI: {rzpStatus.upiEnabled ? 'ON' : 'OFF'} · Card: {rzpStatus.cardEnabled ? 'ON' : 'OFF'}
                    </span>
                  )}
                </div>
                {rzpTestResult && (
                  <p className={`text-xs font-semibold ${rzpTestResult.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'}`}>
                    {rzpTestResult.msg}
                  </p>
                )}
              </div>
            )}

            <input
              type="text"
              value={ownerNote}
              onChange={(e) => {
                dirtyConfigRef.current = true;
                setOwnerNote(e.target.value);
              }}
              placeholder={tr(language, 'পেমেন্ট নোট', 'Settlement note', 'भुगतान नोट')}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            {gatewayNotice && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{gatewayNotice}</p>}
            {gatewayError && <p className="text-xs font-semibold text-red-600 dark:text-red-300">{gatewayError}</p>}
            <button
              type="submit"
              disabled={gatewaySaving}
              className="px-5 py-2.5 bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              {gatewaySaving ? '...' : tr(language, 'গেটওয়ে সেভ করুন', 'Save Payment Gateway', 'गेटवे सेव करें')}
            </button>
          </form>

          {/* Card 4: Direct UPI & QR */}
          {(ownerPaymentGateway === 'upi_qr' || ownerPaymentGateway === 'both') && (
            <form
              onSubmit={handleSaveUpiQrOnly}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <QrCode className="w-4 h-4 text-blue-700" />
                <span>{tr(language, '৪. App Owner UPI ও QR স্ক্যানার', '4. App Owner UPI & QR Scanner', '4. App Owner UPI और QR स्कैनर')}</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  type="text"
                  value={ownerUpiId}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setOwnerUpiId(e.target.value);
                  }}
                  placeholder={tr(language, 'App Owner UPI আইডি', 'App Owner UPI ID', 'App Owner UPI ID')}
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleOwnerQrUpload(file);
                  }}
                  className="block w-full text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg p-1.5"
                />
              </div>
              {ownerQrLinkStatus && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{ownerQrLinkStatus}</p>}
              {ownerQrUrl && (
                <div className="flex items-center gap-3 p-2.5 bg-slate-50 dark:bg-slate-800 rounded-xl max-w-sm">
                  <img src={ownerQrUrl} alt="Owner QR" className="w-16 h-16 object-contain bg-white rounded p-1" />
                  <div className="text-xs font-mono truncate">{ownerUpiId}</div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={ownerPayeeName}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setOwnerPayeeName(e.target.value);
                  }}
                  placeholder="Payee Name"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="tel"
                  maxLength={10}
                  value={ownerPhonePeNumber}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setOwnerPhonePeNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                  }}
                  placeholder="UPI Mobile No."
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="text"
                  maxLength={6}
                  value={ownerMerchantCode}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setOwnerMerchantCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  }}
                  placeholder="MCC"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={ownerDocumentType}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setOwnerDocumentType(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="PhonePe Business MID">UPI / PhonePe / GPay Business MID</option>
                  <option value="Trade License">Trade License</option>
                  <option value="PAN Card">PAN Card</option>
                  <option value="GSTIN">GSTIN</option>
                </select>
                <input
                  type="text"
                  value={ownerDocumentNumber}
                  onChange={(e) => {
                    dirtyConfigRef.current = true;
                    setOwnerDocumentNumber(e.target.value);
                  }}
                  placeholder="MID / Document No."
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              {upiNotice && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{upiNotice}</p>}
              {upiError && <p className="text-xs font-semibold text-red-600 dark:text-red-300">{upiError}</p>}
              <button
                type="submit"
                disabled={upiSaving || mediaUploading === 'ownerqr'}
                className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                {upiSaving ? '...' : tr(language, 'UPI ও QR সেভ করুন', 'Save UPI & QR Scanner', 'UPI व QR सेव करें')}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Tab 3: Offers, Global Promo Coupons & Delivery Apps */}
      {tab === 'offers_apps' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Highlight Offers */}
          <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {tr(language, 'হাইলাইট অফারসমূহ', 'Highlight Offers', 'हाइलाइट ऑफर्स')} ({offers.length})
            </h2>
            {offers.map((of) => (
              <div
                key={of.id}
                className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                    {of.shopName} · PIN {of.pinCode}
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{of.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Boost ₹{of.boostFeePaid} {of.paymentRef ? `· ${of.paymentRef}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateOfferStatusFirestore(of.id, of.status === 'active' ? 'paused' : 'active')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                      of.status === 'active'
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 text-emerald-800 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {of.status === 'active' ? 'Active' : of.status === 'pending_system_check' ? 'Approve' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteOfferFirestore(of.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Delivery Hub + Global Coupons */}
          <div className="lg:col-span-6 space-y-6">
            {/* Delivery Apps */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tr(language, 'ডেলিভারি, ওষুধ ও ফুড অ্যাপ হাব', 'Delivery & Quick App Hub Links', 'डिलीवरी ऐप हब')}
              </h2>
              <form onSubmit={handleAddDeliveryApp} className="space-y-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    placeholder="App name"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <select
                    value={appCat}
                    onChange={(e) => setAppCat(e.target.value as 'delivery' | 'medicine' | 'food')}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="delivery">Delivery</option>
                    <option value="medicine">Medicine</option>
                    <option value="food">Food</option>
                  </select>
                </div>
                <input
                  type="text"
                  value={appDesc}
                  onChange={(e) => setAppDesc(e.target.value)}
                  placeholder="Short description"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <div className="flex gap-2">
                  <input
                    type="url"
                    required
                    value={appUrl}
                    onChange={(e) => setAppUrl(e.target.value)}
                    placeholder={tr(language, 'অ্যাপের ওয়েবসাইট লিংক (URL)', 'App website link (URL)', 'ऐप लिंक (URL)')}
                    className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Add App
                  </button>
                </div>
              </form>
              <div className="space-y-2">
                {deliveryApps.map((app) => (
                  <div key={app.id} className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">{app.name} · {app.category}</p>
                      <a href={app.url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-blue-600 inline-flex items-center gap-1 hover:underline truncate max-w-full">
                        <span className="truncate">{app.url}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateDeliveryAppFirestore(app.id, { isActive: !app.isActive })}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                          app.isActive ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600'
                        }`}
                      >
                        {app.isActive ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteDeliveryAppFirestore(app.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Global Promo Coupons */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <TicketPercent className="w-4 h-4 text-blue-700" />
                <span>{tr(language, 'গ্লোবাল প্ল্যাটফর্ম কুপন (সকল দোকানে প্রযোজ্য)', 'Global Platform Promo Coupons', 'ग्लोबल प्लेटफॉर्म कूपन')}</span>
              </h2>
              <form onSubmit={handleAddGlobalCoupon} className="space-y-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={globalCode}
                    onChange={(e) => setGlobalCode(e.target.value.toUpperCase())}
                    placeholder={tr(language, 'কুপন কোড', 'Coupon Code', 'कूपन कोड')}
                    className="px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    type="text"
                    value={globalTitle}
                    onChange={(e) => setGlobalTitle(e.target.value)}
                    placeholder={tr(language, 'কুপনের শিরোনাম', 'Coupon Title', 'कूपन शीर्षक')}
                    className="px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <select
                    value={globalType}
                    onChange={(e) => setGlobalType(e.target.value as 'percent' | 'flat')}
                    className="px-2 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    <option value="percent">% Off</option>
                    <option value="flat">₹ Flat</option>
                  </select>
                  <input
                    type="number"
                    required
                    value={globalVal}
                    onChange={(e) => setGlobalVal(e.target.value)}
                    placeholder="Val"
                    className="px-2 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <input
                    type="number"
                    value={globalMin}
                    onChange={(e) => setGlobalMin(e.target.value)}
                    placeholder="Min ₹"
                    className="px-2 py-2 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 bg-blue-700 text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    + Add
                  </button>
                </div>
              </form>
              <div className="space-y-2">
                {globalCoupons.map((cpn) => (
                  <div key={cpn.id} className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black font-mono text-blue-700 dark:text-blue-400">{cpn.code}</p>
                      <p className="text-[11px] text-slate-500">
                        {cpn.discountType === 'percent' ? `${cpn.discountValue}% OFF` : `₹${cpn.discountValue} OFF`} · Min ₹{cpn.minOrderAmount}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleCouponFirestore(cpn.id, !cpn.isActive)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
                          cpn.isActive ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {cpn.isActive ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCouponFirestore(cpn.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Google Email Employee Invite & Registered User Directory */}
      {tab === 'employees' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleInviteEmployee}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-700" />
              <span>{tr(language, 'Google ইমেইল দিয়ে কর্মচারী যুক্ত করুন', 'Invite Field Employee by Google Email', 'Google ईमेल से कर्मचारी जोड़ें')}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tr(
                language,
                'নির্ধারিত Google ইমেইল দিয়ে সাইন-ইন করার সাথে সাথেই তিনি স্বয়ংক্রিয়ভাবে Employee প্যানেলের অ্যাক্সেস পেয়ে যাবেন।',
                'As soon as they sign in with this Google email, their account automatically activates as a Field Employee for this PIN code.',
                'इस Google ईमेल से साइन-इन करते ही उन्हें स्वतः Employee पैनल मिल जाएगा।'
              )}
            </p>
            <input
              type="email"
              required
              value={empEmail}
              onChange={(e) => setEmpEmail(e.target.value)}
              placeholder={tr(language, 'কর্মচারীর Gmail ঠিকানা', 'Employee Gmail address', 'कर्मचारी का Gmail')}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              required
              value={empName}
              onChange={(e) => setEmpName(e.target.value)}
              placeholder={tr(language, 'কর্মচারীর নাম', 'Employee Full Name', 'कर्मचारी का नाम')}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                maxLength={6}
                value={empPinCode}
                onChange={(e) => setEmpPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="PIN Code (6 digits)"
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="text"
                value={empAreaName}
                onChange={(e) => setEmpAreaName(e.target.value)}
                placeholder="Area Name"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <input
              type="text"
              required
              value={empProfession}
              onChange={(e) => setEmpProfession(e.target.value)}
              placeholder="Profession / Role"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="tel"
              required
              value={empContactNumber}
              onChange={(e) => setEmpContactNumber(e.target.value)}
              placeholder="Support Phone (10 digits)"
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              disabled={invitingEmp}
              className="w-full py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              {invitingEmp ? '...' : tr(language, 'কর্মচারী আমন্ত্রণ পাঠান', 'Save Employee Invite', 'कर्मचारी आमंत्रण सेव करें')}
            </button>

            {/* Support Directory Quick List */}
            {supportOfficers.length > 0 && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {tr(language, 'পাবলিক সাপোর্ট ডিরেক্টরি', 'Public Support Directory', 'सार्वजनिक सहायता निर्देशिका')} ({supportOfficers.length})
                </p>
                {supportOfficers.map((sup) => (
                  <div key={sup.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold truncate">{sup.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">PIN {sup.pinCode} · {sup.contactNumber}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteSupportOfficerFirestore(sup.id)}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tr(language, `নিবন্ধিত ইউজার ও ক্লায়েন্ট (${allUsers.length})`, `Registered Users & Clients (${allUsers.length})`, `पंजीकृत उपयोगकर्ता व क्लाइंट (${allUsers.length})`)}
              </h3>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={userSearchQuery}
                  onChange={(e) => setUserSearchQuery(e.target.value)}
                  placeholder={tr(language, 'মোবাইল নম্বর / ইমেইল খুঁজুন...', 'Search mobile / email / name...', 'मोबाइल / ईमेल खोजें...')}
                  className="px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg w-44 sm:w-52"
                />
                <button
                  type="button"
                  onClick={() => void loadDirectory()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingDirectory ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {roleInvites.filter((i) => !i.claimed).length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1.5">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                  Pending Google Invites ({roleInvites.filter((i) => !i.claimed).length})
                </p>
                {roleInvites
                  .filter((i) => !i.claimed)
                  .map((inv) => (
                    <p key={inv.id} className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                      {inv.email} · {inv.name} · PIN {inv.pinCode}
                    </p>
                  ))}
              </div>
            )}

            <div className="space-y-2.5">
              {allUsers
                .filter((u) => {
                  const q = userSearchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (u.name || '').toLowerCase().includes(q) ||
                    (u.email || '').toLowerCase().includes(q) ||
                    (u.mobile || '').includes(q) ||
                    (u.pinCode || '').includes(q)
                  );
                })
                .map((u) => (
                <div key={u.id} className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{u.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {u.email || '—'} · <span className="font-mono">{u.mobile}</span> ·{' '}
                        <span className="font-mono text-blue-700 dark:text-blue-400">PIN {u.pinCode}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-300 px-2 py-0.5 bg-blue-50 dark:bg-blue-950/60 rounded">
                        {u.role}
                      </span>
                      {u.role !== 'app_owner' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingUserId === u.id) {
                              setEditingUserId(null);
                            } else {
                              setEditingUserId(u.id);
                              setEditUserRole(u.role);
                              setEditUserPin(u.pinCode || '');
                              setEditUserArea(u.areaName || '');
                              setEditUserProf(u.profession || '');
                              setEditUserContact(u.contactNumber || u.mobile || '');
                              setEditUserMobile(u.mobile || '');
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer"
                        >
                          Edit Role / Mobile / PIN
                        </button>
                      )}
                    </div>
                  </div>

                  {editingUserId === u.id && (
                    <form
                      onSubmit={(e) => handleUpdateUserRole(e, u)}
                      className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2"
                    >
                      <select
                        value={editUserRole}
                        onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                        className="px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                      >
                        <option value="customer">customer</option>
                        <option value="employee">employee (Client Support)</option>
                        <option value="shop_owner">shop_owner</option>
                      </select>
                      <input
                        type="tel"
                        maxLength={10}
                        value={editUserMobile}
                        onChange={(e) => setEditUserMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="Login Mobile No (10 digits)"
                        className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <input
                        type="text"
                        maxLength={6}
                        value={editUserPin}
                        onChange={(e) => setEditUserPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="PIN Code"
                        className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <input
                        type="text"
                        value={editUserProf}
                        onChange={(e) => setEditUserProf(e.target.value)}
                        placeholder="Profession"
                        className="px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                      />
                      <button
                        type="submit"
                        className="sm:col-span-2 px-3 py-1.5 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        Save Role & Mobile
                      </button>
                    </form>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Cloud Backup & Restore */}
      {tab === 'backup' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {tr(language, 'ক্লাউড ডাটাবেস ব্যাকআপ ও রিস্টোর (.json)', 'Cloud Firestore Backup & Restore (.json)', 'क्लाउड बैकअप व रीस्टोर (.json)')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  language,
                  'আপনার সমস্ত তথ্য স্থায়ীভাবে Google Cloud Firestore-এ সংরক্ষিত আছে। এখান থেকে অতিরিক্ত অফলাইন ব্যাকআপও ডাউনলোড করতে পারবেন।',
                  'All app settings, shops, products, offers, and orders live permanently in Cloud Firestore. Export or restore a JSON snapshot anytime.',
                  'आपका सारा डेटा स्थायी रूप से Cloud Firestore में सुरक्षित है। यहाँ से JSON बैकअप डाउनलोड या रीस्टोर करें।'
                )}
              </p>
            </div>
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200">
              v{config.appVersion || '2.1.0'}
            </span>
          </div>

          {backupNotice && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{backupNotice}</p>}
          {backupError && <p className="text-xs font-semibold text-red-600 dark:text-red-300">{backupError}</p>}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={backupLoading}
              onClick={handleExportBackup}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{backupLoading ? '...' : tr(language, 'সম্পূর্ণ ব্যাকআপ ডাউনলোড (.json)', 'Download Full Backup (.json)', 'पूरा बैकअप डाउनलोड (.json)')}</span>
            </button>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-bold rounded-xl cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{restoreLoading ? '...' : tr(language, 'ব্যাকআপ ফাইল থেকে রিস্টোর করুন', 'Restore from Backup (.json)', 'बैकअप से रीस्टोर करें')}</span>
              <input
                type="file"
                accept="application/json,.json"
                disabled={restoreLoading}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleRestoreBackup(file);
                }}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
