import React, { useEffect, useMemo, useRef, useState } from 'react';
import { t, tr } from '../i18n';
import { INDIAN_LANGUAGES } from '../locales/indianLanguages';
import { auth } from '../firebaseConfig';
import {
  cancelOrderByCustomerFirestore,
  hasPasswordProviderLinked,
  removeCartItemFirestore,
  requestReturnByCustomerFirestore,
  saveOrUpdateAccountPassword,
  sendGmailPasswordReset,
  submitOrderUpiPaymentFirestore,
  submitReviewFirestore,
  updateCartItemQtyFirestore,
  updateMyProfile,
} from '../services/firestoreDb';
import type {
  CartItem,
  Language,
  Order,
  Review,
  SavedItem,
  ThemeMode,
  UserProfile,
} from '../types';
import { MapLocationWidget } from './MapLocationWidget';
import { FlipkartOrderTracker, type SupportEmployeeSummary } from './FlipkartOrderTracker';
import { FlipkartPaymentGateway } from './FlipkartPaymentGateway';
import { createServerRazorpayOrder, openRazorpayCheckout } from '../utils/razorpayCheckout';
import { PolicyGuideContent, type PolicySectionId } from './PolicyGuideContent';
import {
  User,
  MapPin,
  ShoppingCart,
  Receipt,
  Globe,
  CheckCircle2,
  Clock,
  XCircle,
  Trash2,
  ArrowRight,
  Heart,
  ChevronDown,
  ChevronUp,
  Truck,
  Smartphone,
  ShieldCheck,
  CreditCard,
  Sun,
  Moon,
  Star,
  Lock,
  Mail,
  Eye,
  EyeOff,
} from 'lucide-react';

export type SettingsTab = 'history' | 'profile' | 'policies' | 'address' | 'cart_saved' | 'language';

interface SettingsViewProps {
  initialTab?: SettingsTab;
  language: Language;
  onLanguageChange: (lang: Language) => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  orders: Order[];
  cartItems: CartItem[];
  savedItems: SavedItem[];
  supportOfficers?: SupportEmployeeSummary[];
  reviews?: Review[];
  onToggleSave: (itemType: 'product' | 'shop', itemId: string, shopId?: string) => void;
  onOpenShop: (shopId: string, productId?: string) => void;
}

const FALLBACK_IMG = '/src/assets/images/hero_velo_market_1795271862191.jpg';

export const SettingsView: React.FC<SettingsViewProps> = ({
  initialTab = 'history',
  language,
  onLanguageChange,
  theme,
  onThemeChange,
  user,
  onUserUpdated,
  orders,
  cartItems,
  savedItems,
  supportOfficers = [],
  reviews = [],
  onToggleSave,
  onOpenShop,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [name, setName] = useState(user.name);
  const [mobile, setMobile] = useState(user.mobile);
  const [areaName, setAreaName] = useState(user.areaName);
  const [pinCode, setPinCode] = useState(user.pinCode);
  const [address, setAddress] = useState(user.address);
  const [coords, setCoords] = useState({ lat: user.lat, lng: user.lng });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [submittingUtrId, setSubmittingUtrId] = useState<string>('');
  const [utrError, setUtrError] = useState<string>('');
  const [cardFeedback, setCardFeedback] = useState<
    Record<string, { error?: string; success?: string }>
  >({});
  const [expandedTracks, setExpandedTracks] = useState<Record<string, boolean>>({});
  const [expandedPayOrders, setExpandedPayOrders] = useState<Record<string, boolean>>({});
  const [pendingPayMethodByOrder, setPendingPayMethodByOrder] = useState<
    Record<string, 'razorpay' | 'upi_qr'>
  >({});
  const [rzpPayingOrderId, setRzpPayingOrderId] = useState<string>('');
  const [policySection, setPolicySection] = useState<PolicySectionId>('return');

  // Inline Rate & Review State for Delivered Orders
  const [openReviewOrderId, setOpenReviewOrderId] = useState<string>('');
  const [reviewRatings, setReviewRatings] = useState<Record<string, number>>({});
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [submittingReviewId, setSubmittingReviewId] = useState<string>('');

  // Mobile + Password Login & Gmail Reset Security State
  const [secPassword, setSecPassword] = useState('');
  const [secConfirm, setSecConfirm] = useState('');
  const [secShowPassword, setSecShowPassword] = useState(false);
  const [secSaving, setSecSaving] = useState(false);
  const [secResetSending, setSecResetSending] = useState(false);
  const [secNotice, setSecNotice] = useState('');
  const [secError, setSecError] = useState('');
  const [passwordLinked, setPasswordLinked] = useState(() => hasPasswordProviderLinked(auth.currentUser));

  const dirtyProfileRef = useRef(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (dirtyProfileRef.current) return;
    setName(user.name);
    setMobile(user.mobile);
    setAreaName(user.areaName);
    setPinCode(user.pinCode);
    setAddress(user.address);
    setCoords({ lat: user.lat, lng: user.lng });
    setPasswordLinked(hasPasswordProviderLinked(auth.currentUser));
  }, [user]);

  const ordersMap = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const reviewsByOrderId = useMemo(() => {
    const map = new Map<string, Review>();
    for (const r of reviews) {
      if (r.userId === user.id && r.orderId) {
        map.set(r.orderId, r);
      }
    }
    return map;
  }, [reviews, user.id]);

  // Group cart items by shop for clean multi-shop checkout
  const cartGroups = useMemo(() => {
    const map = new Map<
      string,
      { shopId: string; shopName: string; items: CartItem[]; subtotal: number }
    >();
    for (const item of cartItems) {
      const existing = map.get(item.shopId);
      if (existing) {
        existing.items.push(item);
        existing.subtotal += item.price * item.quantity;
      } else {
        map.set(item.shopId, {
          shopId: item.shopId,
          shopName: item.shopName,
          items: [item],
          subtotal: item.price * item.quantity,
        });
      }
    }
    return Array.from(map.values());
  }, [cartItems]);

  const handleCancelOrder = async (orderId: string, reason: string) => {
    const order = ordersMap.get(orderId);
    if (!order) return;
    await cancelOrderByCustomerFirestore(order, reason);
    const isUpiPaid =
      order.paymentMode === 'UPI' &&
      (order.paymentStatus === 'Paid' || order.paymentStatus === 'Checking');
    setNotice(
      isUpiPaid
        ? tr(
            language,
            `অর্ডার ${orderId} ক্যানসেল হয়েছে। দোকানদারকে ৩ দিনের মধ্যে UPI টাকা ফেরত দিতে হবে।`,
            `Order ${orderId} cancelled. Shop Owner must refund your UPI payment within 3 days.`,
            `ऑर्डर ${orderId} कैंसल हो गया है। दुकानदार को 3 दिनों के भीतर UPI रिफंड करना होगा।`
          )
        : tr(
            language,
            `অর্ডার ${orderId} ক্যানসেল হয়েছে।`,
            `Order ${orderId} cancelled.`,
            `ऑर्डर ${orderId} कैंसल हो गया है।`
          )
    );
  };

  const handleReturnOrder = async (orderId: string, reason: string, note: string) => {
    const order = ordersMap.get(orderId);
    if (!order) return;
    await requestReturnByCustomerFirestore(order, reason, note);
    setNotice(
      tr(
        language,
        `অর্ডার ${orderId}-এর রিটার্ন রিকোয়েস্ট পাঠানো হয়েছে।`,
        `Return request submitted for order ${orderId}.`,
        `ऑर्डर ${orderId} के लिए रिटर्न रिक्वेस्ट भेज दी गई है।`
      )
    );
  };

  const isTrackerOpen = (ord: Order, index: number) => {
    if (expandedTracks[ord.id] !== undefined) return expandedTracks[ord.id];
    return index === 0 || (ord.orderStatus !== 'Delivered' && ord.orderStatus !== 'Cancelled');
  };

  const toggleTracker = (ordId: string, currentOpen: boolean) => {
    setExpandedTracks((prev) => ({ ...prev, [ordId]: !currentOpen }));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    setUtrError('');
    try {
      const cleanMobile = mobile.replace(/\D/g, '').slice(-10);
      if (cleanMobile.length !== 10) {
        throw new Error(
          tr(
            language,
            'সঠিক ১০ সংখ্যার মোবাইল নম্বর লিখুন।',
            'Please enter a valid 10-digit mobile number.',
            'कृपया सही 10 अंकों का मोबाइल नंबर दर्ज करें।'
          )
        );
      }
      const cleanPin = pinCode.replace(/\D/g, '').slice(0, 6);
      if (cleanPin.length !== 6) {
        throw new Error(
          tr(
            language,
            'সঠিক ৬ সংখ্যার PIN কোড লিখুন।',
            'Please enter a valid 6-digit PIN code.',
            'कृपया सही 6 अंकों का PIN कोड दर्ज करें।'
          )
        );
      }
      const updated = await updateMyProfile(user.id, {
        name: name.trim(),
        mobile: cleanMobile,
        areaName: areaName.trim() || `PIN ${cleanPin}`,
        pinCode: cleanPin,
        address: address.trim(),
        lat: coords.lat,
        lng: coords.lng,
        language,
      });
      dirtyProfileRef.current = false;
      onUserUpdated(updated);
      setNotice(tr(language, 'সফলভাবে সেভ হয়েছে!', 'Saved permanently!', 'सफलतापूर्वक सेव हो गया!'));
    } catch (err: any) {
      setUtrError(err?.message || 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitPendingUpiUtr = async (orderId: string) => {
    const ord = ordersMap.get(orderId);
    if (!ord) return;
    const ref = (utrInputs[orderId] || '').trim();
    if (!ref) {
      const err = tr(
        language,
        'অনুগ্রহ করে TRANSACTION ID OR UTR লিখুন।',
        'Please enter TRANSACTION ID OR UTR.',
        'कृपया TRANSACTION ID या UTR दर्ज करें।'
      );
      setUtrError(err);
      setCardFeedback((prev) => ({ ...prev, [orderId]: { error: err } }));
      return;
    }
    setUtrError('');
    setCardFeedback((prev) => ({ ...prev, [orderId]: {} }));
    setSubmittingUtrId(orderId);
    try {
      await submitOrderUpiPaymentFirestore(ord, ref, 'Checking');
      setUtrInputs((prev) => ({ ...prev, [orderId]: '' }));
      const successMsg = tr(
        language,
        'UTR জমা হয়েছে! System Checking by Shop Owner — Shop Owner যাচাই করে অর্ডার কনফার্ম করবেন।',
        'UTR submitted! System Checking by Shop Owner — Pending verification.',
        'UTR सबमिट हो गया! System Checking by Shop Owner — जांच के बाद कन्फर्म होगा।'
      );
      setNotice(successMsg);
      setCardFeedback((prev) => ({ ...prev, [orderId]: { success: successMsg } }));
    } catch (err: any) {
      const errMsg =
        err.message ||
        tr(language, 'UTR জমা করা যায়নি', 'Failed to submit UTR', 'UTR सबमिट करने में विफल');
      setUtrError(errMsg);
      setCardFeedback((prev) => ({ ...prev, [orderId]: { error: errMsg } }));
    } finally {
      setSubmittingUtrId('');
    }
  };

  const handlePayPendingOrderRazorpay = async (ord: Order) => {
    const shopRzpKey = (ord.shopRazorpayKeyId || '').trim();
    if (!/^rzp_(test|live)_[A-Za-z0-9]+$/.test(shopRzpKey)) return;
    setUtrError('');
    setCardFeedback((prev) => ({ ...prev, [ord.id]: {} }));
    setRzpPayingOrderId(ord.id);
    try {
      const serverOrder = await createServerRazorpayOrder({
        scope: 'shop',
        shopId: ord.shopId,
        keyId: shopRzpKey,
        amountRupees: ord.totalAmount,
        receipt: ord.id,
      });
      await openRazorpayCheckout({
        keyId: serverOrder.keyId || shopRzpKey,
        amountRupees: ord.totalAmount,
        orderId: serverOrder.orderId,
        description: `Order ${ord.id} at ${ord.shopName}`,
        prefillName: ord.customerName || user.name,
        prefillContact: ord.customerMobile || user.mobile,
        notes: {
          purpose: 'pending_order_payment',
          order_id: ord.id,
          shop_id: ord.shopId,
        },
        onSuccess: async (response) => {
          try {
            await submitOrderUpiPaymentFirestore(
              ord,
              response.razorpay_payment_id,
              'Paid'
            );
            const successMsg = tr(
              language,
              `Razorpay পেমেন্ট (${response.razorpay_payment_id}) সফল হয়েছে!`,
              `Razorpay payment (${response.razorpay_payment_id}) completed!`,
              `Razorpay भुगतान (${response.razorpay_payment_id}) सफल हुआ!`
            );
            setNotice(successMsg);
            setCardFeedback((prev) => ({ ...prev, [ord.id]: { success: successMsg } }));
          } catch (err: any) {
            const errMsg =
              err?.message ||
              tr(
                language,
                'Razorpay পেমেন্ট রেকর্ড করা যায়নি',
                'Failed to record Razorpay payment',
                'Razorpay भुगतान रिकॉर्ड नहीं हो सका'
              );
            setUtrError(errMsg);
            setCardFeedback((prev) => ({ ...prev, [ord.id]: { error: errMsg } }));
          } finally {
            setRzpPayingOrderId('');
          }
        },
        onDismiss: () => {
          setRzpPayingOrderId('');
        },
        onFailure: (msg) => {
          setRzpPayingOrderId('');
          setUtrError(msg);
          setCardFeedback((prev) => ({ ...prev, [ord.id]: { error: msg } }));
        },
      });
    } catch (err: any) {
      setRzpPayingOrderId('');
      const errMsg =
        err?.message ||
        tr(
          language,
          'Razorpay চেকআউট খোলা যায়নি।',
          'Unable to open Razorpay Checkout.',
          'Razorpay चेकआउट नहीं खुल सका।'
        );
      setUtrError(errMsg);
      setCardFeedback((prev) => ({ ...prev, [ord.id]: { error: errMsg } }));
    }
  };

  const handleSubmitOrderReview = async (ord: Order) => {
    const rating = reviewRatings[ord.id] ?? 5;
    const comment = (reviewComments[ord.id] ?? '').trim();
    if (!comment) {
      setUtrError(
        tr(
          language,
          'অনুগ্রহ করে আপনার মতামত বা রিভিউ লিখুন।',
          'Please write a short review comment before submitting.',
          'कृपया सबमिट करने से पहले अपनी समीक्षा लिखें।'
        )
      );
      return;
    }
    setUtrError('');
    setSubmittingReviewId(ord.id);
    try {
      await submitReviewFirestore({
        user,
        order: ord,
        productId: ord.items[0]?.productId,
        rating,
        comment,
      });
      setOpenReviewOrderId('');
      setNotice(
        tr(
          language,
          'ধন্যবাদ! আপনার ভেরিফায়েড রিভিউ স্থায়ীভাবে সেভ হয়েছে।',
          'Thank you! Your verified review has been saved.',
          'धन्यवाद! आपकी सत्यापित समीक्षा सेव हो गई है।'
        )
      );
    } catch (err: any) {
      setUtrError(err?.message || 'Failed to submit review');
    } finally {
      setSubmittingReviewId('');
    }
  };

  const menuItems: Array<{ id: SettingsTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'history', label: t(language, 'paymentHistory'), icon: Receipt },
    { id: 'cart_saved', label: t(language, 'cartAndSaved'), icon: ShoppingCart },
    { id: 'profile', label: t(language, 'profileInfo'), icon: User },
    {
      id: 'policies',
      label: tr(
        language,
        'নীতিমালা ও যোগাযোগ (Policies)',
        'Policies & About Us',
        'नियम और संपर्क (Policies)'
      ),
      icon: ShieldCheck,
    },
    { id: 'address', label: t(language, 'addressLocation'), icon: MapPin },
    {
      id: 'language',
      label: tr(
        language,
        'ভাষা ও ডে/নাইট মোড',
        'Language & Day/Night',
        'भाषा और डे/नाइट मोड'
      ),
      icon: Globe,
    },
  ];

  const renderOrderCard = (ord: Order, index: number) => {
    const trackerOpen = isTrackerOpen(ord, index);
    const isConfirmedByShopOwner =
      ord.orderStatus === 'Confirmed' ||
      ord.orderStatus === 'Packed' ||
      ord.orderStatus === 'Shipped' ||
      ord.orderStatus === 'Out for Delivery' ||
      ord.orderStatus === 'Delivered';
    const ordRzpKey = (ord.shopRazorpayKeyId || '').trim();
    const ordGwMode = ord.shopPaymentGatewayMode || 'upi_qr';
    const canOrdRzp =
      /^rzp_(test|live)_[A-Za-z0-9]+$/.test(ordRzpKey) &&
      (ordGwMode === 'razorpay' || ordGwMode === 'both');
    const canOrdUpi = ordGwMode === 'upi_qr' || ordGwMode === 'both' || !canOrdRzp;
    const activeOrdPayMethod =
      pendingPayMethodByOrder[ord.id] || (canOrdRzp ? 'razorpay' : 'upi_qr');
    const existingReview = reviewsByOrderId.get(ord.id);
    const isReviewOpen = openReviewOrderId === ord.id;
    const currentRating = reviewRatings[ord.id] ?? existingReview?.rating ?? 5;
    const currentComment = reviewComments[ord.id] ?? existingReview?.comment ?? '';

    return (
      <div
        key={ord.id}
        className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 bg-white dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-words">
              {ord.id} · {new Date(ord.createdAt).toLocaleString()}
            </p>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 break-words">
              {ord.shopName}
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {ord.orderStatus === 'Cancelled' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800">
                  <XCircle className="w-3 h-3 shrink-0" />
                  {tr(language, 'অর্ডার বাতিল (Cancelled)', 'Order Cancelled', 'ऑर्डर कैंसल')}
                </span>
              ) : isConfirmedByShopOwner ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  {tr(
                    language,
                    `Shop Owner কনফার্ম করেছেন (${ord.orderStatus})`,
                    `Shop Owner Confirmed (${ord.orderStatus})`,
                    `दुकानदार ने कन्फर्म किया (${ord.orderStatus})`
                  )}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  <Clock className="w-3 h-3 shrink-0" />
                  {ord.paymentMode === 'UPI' && ord.paymentStatus === 'Checking'
                    ? tr(
                        language,
                        'System Checking by Shop Owner — কনফার্মেশনের অপেক্ষায়',
                        'System Checking by Shop Owner — Pending Confirmation',
                        'System Checking by Shop Owner — कन्फर्मेशन प्रतीक्षित'
                      )
                    : tr(
                        language,
                        'অর্ডার হয়েছে — Shop Owner কনফার্মেশনের অপেক্ষায়',
                        'Placed — Pending Shop Owner Confirmation',
                        'ऑर्डर हुआ — दुकानदार की पुष्टि प्रतीक्षित'
                      )}
                </span>
              )}
              {ord.couponCode && ord.discountAmount && ord.discountAmount > 0 && (
                <span className="px-2 py-0.5 text-[11px] font-mono font-bold rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  {ord.couponCode} (−₹{ord.discountAmount})
                </span>
              )}
            </div>
          </div>

          <div className="text-left sm:text-right shrink-0">
            <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              ₹{ord.totalAmount}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ord.paymentMode} · {ord.orderStatus}
            </p>
          </div>
        </div>

        {/* Payment Status & UTR Details */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {ord.paymentStatus === 'Paid' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {t(language, 'paid')}
              </span>
            ) : ord.paymentStatus === 'Checking' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 font-bold border border-blue-200 dark:border-blue-800">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                {t(language, 'checking')}
              </span>
            ) : ord.paymentStatus === 'Failed' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 font-bold border border-red-200 dark:border-red-800">
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                {t(language, 'failed')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                {t(language, 'pending')}
              </span>
            )}
            {ord.paymentRef && (
              <span className="font-mono text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded break-all">
                {ord.paymentRef.startsWith('pay_')
                  ? tr(language, 'পেমেন্ট ID', 'Payment ID', 'पेमेंट ID')
                  : 'UTR'}
                : {ord.paymentRef}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {ord.orderStatus === 'Delivered' && (
              <button
                type="button"
                onClick={() => setOpenReviewOrderId(isReviewOpen ? '' : ord.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-lg cursor-pointer"
              >
                <Star className="w-3.5 h-3.5 fill-current shrink-0" />
                <span>
                  {existingReview
                    ? tr(
                        language,
                        `আপনার রিভিউ (${existingReview.rating}★)`,
                        `Your Review (${existingReview.rating}★)`,
                        `आपकी समीक्षा (${existingReview.rating}★)`
                      )
                    : tr(language, 'রেটিং ও রিভিউ দিন', 'Rate & Review', 'रेटिंग और समीक्षा दें')}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => toggleTracker(ord.id, trackerOpen)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 rounded-lg shrink-0 cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5 shrink-0" />
              <span>{tr(language, 'ট্র্যাক অর্ডার', 'Track Order', 'ऑर्डर ट्रैक करें')}</span>
              {trackerOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Verified Rate & Review Composer / Display */}
        {ord.orderStatus === 'Delivered' && (existingReview || isReviewOpen) && (
          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2.5 text-xs">
            {existingReview && !isReviewOpen ? (
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                    {Array.from({ length: existingReview.rating }).map((_, idx) => (
                      <Star key={idx} className="w-3.5 h-3.5 fill-current" />
                    ))}
                    <span className="ml-1 text-slate-900 dark:text-slate-100">
                      {existingReview.rating}/5 ·{' '}
                      {tr(language, 'ভেরিফায়েড ক্রেতা', 'Verified Buyer', 'सत्यापित खरीदार')}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">{existingReview.comment}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReviewRatings((p) => ({ ...p, [ord.id]: existingReview.rating }));
                    setReviewComments((p) => ({ ...p, [ord.id]: existingReview.comment }));
                    setOpenReviewOrderId(ord.id);
                  }}
                  className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                >
                  {tr(language, 'এডিট', 'Edit', 'संपादित करें')}
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-slate-100">
                    {tr(language, 'স্টার রেটিং বেছে নিন:', 'Select Star Rating:', 'स्टार रेटिंग चुनें:')}
                  </span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <button
                        key={starVal}
                        type="button"
                        onClick={() => setReviewRatings((p) => ({ ...p, [ord.id]: starVal }))}
                        className="p-1 cursor-pointer"
                        aria-label={`${starVal} stars`}
                      >
                        <Star
                          className={`w-4 h-4 ${
                            starVal <= currentRating
                              ? 'text-amber-500 fill-amber-500'
                              : 'text-slate-300 dark:text-slate-600'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={currentComment}
                  onChange={(e) => setReviewComments((p) => ({ ...p, [ord.id]: e.target.value }))}
                  placeholder={tr(
                    language,
                    'প্রোডাক্টের মান ও ডেলিভারি সম্পর্কে আপনার অভিজ্ঞতা লিখুন...',
                    'Share your experience with product quality & delivery...',
                    'उत्पाद की गुणवत्ता और डिलीवरी के बारे में अपना अनुभव लिखें...'
                  )}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submittingReviewId === ord.id}
                    onClick={() => void handleSubmitOrderReview(ord)}
                    className="px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer"
                  >
                    {submittingReviewId === ord.id
                      ? '...'
                      : tr(language, 'রিভিউ জমা দিন', 'Submit Review', 'समीक्षा सबमिट करें')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenReviewOrderId('')}
                    className="px-3 py-1.5 text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                  >
                    {tr(language, 'বাতিল', 'Cancel', 'रद्द करें')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* If UPI Pending or Failed, render Flipkart-Style Payment Gateway */}
        {ord.paymentMode === 'UPI' &&
          (ord.paymentStatus === 'Pending' || ord.paymentStatus === 'Failed') && (
            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                  <span>
                    {tr(
                      language,
                      'পেমেন্ট বাকি আছে — যেকোনো UPI / QR স্ক্যানার দিয়ে পেমেন্ট করুন:',
                      'Payment Pending — Complete via Any UPI / QR Scanner:',
                      'भुगतान बाकी है — किसी भी UPI / QR स्कैनर से भुगतान करें:'
                    )}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedPayOrders((prev) => ({
                      ...prev,
                      [ord.id]: !(prev[ord.id] ?? index === 0),
                    }))
                  }
                  className="px-3 py-1.5 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  {(expandedPayOrders[ord.id] ?? index === 0)
                    ? tr(language, 'পেমেন্ট বক্স লুকান', 'Hide Payment Box', 'पेमेंट बॉक्स छुपाएं')
                    : tr(
                        language,
                        `এখনই পেমেন্ট করুন (₹${ord.totalAmount})`,
                        `Pay Now (₹${ord.totalAmount})`,
                        `अभी भुगतान करें (₹${ord.totalAmount})`
                      )}
                </button>
              </div>

              {(expandedPayOrders[ord.id] ?? index === 0) && (
                <div className="space-y-3">
                  {canOrdRzp && canOrdUpi && (
                    <div className="p-1 bg-slate-100 dark:bg-slate-800 rounded-xl grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPendingPayMethodByOrder((prev) => ({ ...prev, [ord.id]: 'razorpay' }))
                        }
                        className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          activeOrdPayMethod === 'razorpay'
                            ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5 shrink-0" />
                        <span>Razorpay</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingPayMethodByOrder((prev) => ({ ...prev, [ord.id]: 'upi_qr' }))
                        }
                        className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                          activeOrdPayMethod === 'upi_qr'
                            ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5 shrink-0" />
                        <span>{tr(language, 'যেকোনো UPI / QR', 'Any UPI / QR', 'कोई भी UPI / QR')}</span>
                      </button>
                    </div>
                  )}

                  {canOrdRzp && activeOrdPayMethod === 'razorpay' ? (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
                      <div className="bg-gradient-to-r from-blue-700 via-blue-800 to-indigo-900 text-white p-4 flex items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500 text-white">
                            <ShieldCheck className="w-3 h-3" />
                            Razorpay
                          </span>
                          <h4 className="text-sm font-extrabold">
                            {tr(
                              language,
                              `অর্ডার ${ord.id} · ${ord.shopName}`,
                              `Order ${ord.id} · ${ord.shopName}`,
                              `ऑर्डर ${ord.id} · ${ord.shopName}`
                            )}
                          </h4>
                        </div>
                        <span className="text-lg font-black font-mono tabular-nums">
                          ₹{ord.totalAmount}
                        </span>
                      </div>
                      <div className="p-4 space-y-3">
                        {cardFeedback[ord.id]?.error && (
                          <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
                            {cardFeedback[ord.id]?.error}
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={rzpPayingOrderId === ord.id}
                          onClick={() => void handlePayPendingOrderRazorpay(ord)}
                          className="w-full py-3 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold rounded-xl flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <CreditCard className="w-4 h-4 shrink-0" />
                          <span>
                            {rzpPayingOrderId === ord.id
                              ? tr(
                                  language,
                                  'Razorpay লোড হচ্ছে...',
                                  'Opening Razorpay...',
                                  'Razorpay खुल रहा है...'
                                )
                              : tr(
                                  language,
                                  `Razorpay দিয়ে ₹${ord.totalAmount} পেমেন্ট করুন`,
                                  `Pay ₹${ord.totalAmount} via Razorpay`,
                                  `Razorpay से ₹${ord.totalAmount} भुगतान करें`
                                )}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <FlipkartPaymentGateway
                      upiId={ord.shopUpiId || ''}
                      payeeName={ord.shopPayeeName || ord.shopName}
                      amount={ord.totalAmount}
                      note={`Order ${ord.id} at ${ord.shopName}`}
                      qrImageUrl={ord.shopQrImageUrl}
                      phonePeNumber={ord.shopPhonePeNumber}
                      merchantCode={ord.shopMerchantCode}
                      orderRef={ord.id}
                      merchantVerified={ord.shopMerchantVerified ?? true}
                      merchantDocumentType={ord.shopMerchantDocumentType}
                      merchantDocumentNumber={ord.shopMerchantDocumentNumber}
                      showCodOption={false}
                      allowPayLater={false}
                      upiRef={utrInputs[ord.id] || ''}
                      onUpiRefChange={(val) => {
                        setUtrInputs((prev) => ({ ...prev, [ord.id]: val }));
                        if (cardFeedback[ord.id]?.error) {
                          setCardFeedback((prev) => ({ ...prev, [ord.id]: {} }));
                        }
                      }}
                      onSubmit={() => void handleSubmitPendingUpiUtr(ord.id)}
                      submitting={submittingUtrId === ord.id}
                      errorMessage={cardFeedback[ord.id]?.error || ''}
                      language={language}
                      title={tr(
                        language,
                        `অর্ডার ${ord.id} — যেকোনো UPI / QR পেমেন্ট`,
                        `Pay for Order ${ord.id}`,
                        `ऑर्डर ${ord.id} के लिए भुगतान`
                      )}
                      subtitle={`${ord.shopName} · ${ord.items.length} ${tr(language, 'টি পণ্য', 'items', 'आइटम')}`}
                      submitLabel={tr(
                        language,
                        `পেমেন্ট সম্পন্ন করেছি · UTR জমা দিন (₹${ord.totalAmount})`,
                        `Submit UTR & Verify Payment (₹${ord.totalAmount})`,
                        `UTR सबमिट करें और भुगतान सत्यापित करें (₹${ord.totalAmount})`
                      )}
                    />
                  )}
                </div>
              )}

              {cardFeedback[ord.id]?.success && (
                <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-bold bg-emerald-50 dark:bg-emerald-950/50 p-2 rounded-lg border border-emerald-200 dark:border-emerald-800">
                  {cardFeedback[ord.id]?.success}
                </p>
              )}
            </div>
          )}

        {/* Ordered Items & Delivery Address */}
        <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
          <strong className="text-slate-800 dark:text-slate-100">
            {tr(language, 'পণ্যসমূহ:', 'Items:', 'सामान:')}
          </strong>{' '}
          {ord.items.map((i) => `${i.name} × ${i.quantity} (₹${i.price * i.quantity})`).join(', ')}
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-300 break-words">
          {ord.deliveryType === 'home_delivery'
            ? `${t(language, 'homeDelivery')}: ${ord.customerAddress}${
                ord.customerArea ? `, ${ord.customerArea}` : ''
              } (PIN ${ord.customerPin})`
            : t(language, 'pickup')}
        </p>

        {/* Flipkart-Style Track Order Timeline */}
        {trackerOpen && (
          <FlipkartOrderTracker
            order={ord}
            language={language}
            areaEmployees={supportOfficers}
            onCancelOrder={handleCancelOrder}
            onReturnOrder={handleReturnOrder}
          />
        )}
      </div>
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Flipkart-style Left Settings Navigation */}
      <aside className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">{t(language, 'settings')}</p>
            <p className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
              {user.name}
            </p>
            {user.email && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </p>
            )}
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {user.mobile}
              {user.pinCode ? ` · PIN ${user.pinCode}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
            title={
              theme === 'dark'
                ? tr(language, 'ডে মোড চালু করুন', 'Switch to Day Mode', 'डे मोड चालू करें')
                : tr(language, 'নাইট মোড চালু করুন', 'Switch to Night Mode', 'नाइट मोड चालू करें')
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors shrink-0 cursor-pointer"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span>{tr(language, 'দিন', 'Day', 'डे')}</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-indigo-600" />
                <span>{tr(language, 'রাত', 'Night', 'नाइट')}</span>
              </>
            )}
          </button>
        </div>
        <nav className="p-2 space-y-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setNotice('');
                  setUtrError('');
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 text-sm font-semibold rounded-xl transition-colors text-left cursor-pointer ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Right Content Panel */}
      <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 space-y-6">
        {notice && (
          <div className="px-4 py-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            {notice}
          </div>
        )}
        {utrError && (
          <div className="px-4 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
            {utrError}
          </div>
        )}

        {/* Orders & Track Order */}
        {tab === 'history' && (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {t(language, 'paymentHistory')} ({orders.length})
            </h2>
            {orders.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
                {tr(
                  language,
                  'এখনো কোনো অর্ডার বা পেমেন্ট নেই। এলাকার যেকোনো দোকান থেকে অর্ডার করুন।',
                  'No orders or payments yet. Visit any neighborhood shop to place an order.',
                  'अभी तक कोई ऑर्डर या भुगतान नहीं है। ऑर्डर करने के लिए किसी भी नजदीकी दुकान पर जाएं।'
                )}
              </p>
            ) : (
              <div className="space-y-4">{orders.map((ord, idx) => renderOrderCard(ord, idx))}</div>
            )}
          </div>
        )}

        {/* Cart Grouped by Shop + Saved Items */}
        {tab === 'cart_saved' && (
          <div className="space-y-6">
            <div className="space-y-3">
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {t(language, 'cart')} ({cartItems.length})
              </h2>
              {cartGroups.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {tr(language, 'আপনার কার্ট খালি রয়েছে।', 'Your cart is empty.', 'आपका कार्ट खाली है।')}
                </p>
              ) : (
                <div className="space-y-4">
                  {cartGroups.map((group) => (
                    <div
                      key={group.shopId}
                      className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 bg-slate-50/40 dark:bg-slate-950/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                        <div>
                          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {group.shopName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {group.items.length}{' '}
                            {tr(language, 'টি পণ্য', 'items', 'आइटम')} ·{' '}
                            {tr(language, 'মোট', 'Subtotal', 'कुल')}: ₹{group.subtotal}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenShop(group.shopId)}
                          className="px-3.5 py-2 text-xs font-bold text-white bg-blue-700 hover:bg-blue-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>
                            {tr(
                              language,
                              `দোকান চেকআউট (₹${group.subtotal})`,
                              `Checkout Shop (₹${group.subtotal})`,
                              `दुकान चेकआउट (₹${group.subtotal})`
                            )}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-2">
                        {group.items.map((item) => (
                          <div
                            key={item.id}
                            className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <img
                                src={item.imageUrl || FALLBACK_IMG}
                                alt={item.productName}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).src = FALLBACK_IMG;
                                }}
                                className="w-14 h-14 object-cover rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {item.productName}
                                </p>
                                <p className="text-xs font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                                  ₹{item.price} × {item.quantity} = ₹{item.price * item.quantity}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 shrink-0">
                              <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateCartItemQtyFirestore(item.id, item.quantity - 1)
                                  }
                                  className="px-2.5 py-1 text-xs font-bold cursor-pointer"
                                >
                                  −
                                </button>
                                <span className="px-2 text-xs font-mono tabular-nums">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateCartItemQtyFirestore(item.id, item.quantity + 1)
                                  }
                                  className="px-2.5 py-1 text-xs font-bold cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => void removeCartItemFirestore(item.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                                aria-label="Remove item"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {t(language, 'savedItem')} ({savedItems.length})
              </h3>
              {savedItems.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {tr(
                    language,
                    'এখনো কোনো প্রোডাক্ট বা দোকান সেভ করা হয়নি।',
                    'No saved products or shops yet.',
                    'अभी तक कोई प्रोडक्ट या दुकान सेव नहीं की गई है।'
                  )}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {savedItems.map((sv) => (
                    <div
                      key={sv.id}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2 bg-white dark:bg-slate-950/40"
                    >
                      <div
                        onClick={() =>
                          onOpenShop(sv.shopId, sv.itemType === 'product' ? sv.itemId : undefined)
                        }
                        className="cursor-pointer min-w-0 flex-1"
                      >
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {sv.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {sv.subtitle}
                          {sv.price ? ` · ₹${sv.price}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleSave(sv.itemType, sv.itemId, sv.shopId)}
                        className="p-1.5 text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        <Heart className="w-4 h-4 fill-current" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Profile Info + Orders Overview */}
        {tab === 'profile' && (
          <div className="space-y-6">
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {t(language, 'profileInfo')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t(language, 'nameLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      dirtyProfileRef.current = true;
                      setName(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t(language, 'mobileLabel')}
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={mobile}
                    onChange={(e) => {
                      dirtyProfileRef.current = true;
                      setMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                    }}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>
              </div>
              {user.email && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {tr(language, 'সংযুক্ত Google ইমেইল (স্থায়ী লগইন)', 'Linked Google Email (Permanent Login)', 'लिंक किया गया Google ईमेल')}
                  </label>
                  <input
                    type="text"
                    disabled
                    value={user.email}
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500 dark:text-slate-400"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
              >
                {saving ? '...' : t(language, 'saveChanges')}
              </button>
            </form>

            {/* Mobile No + Password Login Security & Gmail Reset */}
            <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    {tr(
                      language,
                      'মোবাইল নম্বর ও পাসওয়ার্ড লগইন সুরক্ষা',
                      'Mobile No & Password Login Security',
                      'मोबाइल नंबर और पासवर्ड लॉगिन सुरक्षा'
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {passwordLinked
                      ? tr(
                          language,
                          'আপনার অ্যাকাউন্টে পাসওয়ার্ড সেভ করা আছে। আপনি মোবাইল নম্বর বা Gmail + পাসওয়ার্ড দিয়ে লগইন করতে পারবেন এবং চাইলে পাসওয়ার্ড পরিবর্তন করতে পারবেন।',
                          'Password login is active on your account. You can sign in using your 10-digit Mobile No or Gmail + Password, or update your password below.',
                          'आपके खाते पर पासवर्ड लॉगिन सक्रिय है। आप 10-अंकों के मोबाइल नंबर या Gmail + पासवर्ड से लॉगिन कर सकते हैं।'
                        )
                      : tr(
                          language,
                          'Google সাইন ইন ছাড়াও ১০-সংখ্যার মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে সরাসরি লগইন করতে এখানে পাসওয়ার্ড সেভ করুন।',
                          'Set a password here so you can also sign in anytime with your 10-digit Mobile Number & Password alongside Google Sign-In.',
                          'Google साइन-इन के साथ-साथ अपने 10-अंकों के मोबाइल नंबर और पासवर्ड से लॉगिन करने के लिए यहाँ पासवर्ड सेव करें।'
                        )}
                  </p>
                </div>
                {passwordLinked && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-md">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {tr(language, 'পাসওয়ার্ড সক্রিয়', 'Password Active', 'पासवर्ड सक्रिय')}
                  </span>
                )}
              </div>

              {mobile.replace(/\D/g, '').length !== 10 && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300">
                  {tr(
                    language,
                    'মোবাইল নম্বর দিয়ে লগইন চালু করতে উপরের প্রোফাইল ফর্মে আপনার ১০-সংখ্যার মোবাইল নম্বর লিখে "Save Changes" দিন।',
                    'Save a 10-digit mobile number in the profile form above so Mobile Number login maps to your account.',
                    'मोबाइल नंबर लॉगिन के लिए ऊपर प्रोफ़ाइल फॉर्म में अपना 10-अंकों का मोबाइल नंबर सेव करें।'
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {tr(language, 'নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)', 'New Password (min 6 chars)', 'नया पासवर्ड (कम से कम 6 अक्षर)')}
                  </label>
                  <div className="relative">
                    <input
                      type={secShowPassword ? 'text' : 'password'}
                      value={secPassword}
                      onChange={(e) => {
                        setSecPassword(e.target.value);
                        setSecError('');
                        setSecNotice('');
                      }}
                      placeholder={tr(language, 'নতুন পাসওয়ার্ড লিখুন', 'Enter new password', 'नया पासवर्ड लिखें')}
                      className="w-full px-3.5 py-2 pr-9 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setSecShowPassword((v) => !v)}
                      aria-label="Toggle password"
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {secShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {tr(language, 'পাসওয়ার্ড নিশ্চিত করুন', 'Confirm Password', 'पासवर्ड की पुष्टि करें')}
                  </label>
                  <input
                    type={secShowPassword ? 'text' : 'password'}
                    value={secConfirm}
                    onChange={(e) => {
                      setSecConfirm(e.target.value);
                      setSecError('');
                      setSecNotice('');
                    }}
                    placeholder={tr(language, 'পুনরায় পাসওয়ার্ড লিখুন', 'Re-enter password', 'पासवर्ड दोबारा लिखें')}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>
              </div>

              {secError && (
                <p className="text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2 max-w-xl">
                  {secError}
                </p>
              )}
              {secNotice && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2 max-w-xl">
                  {secNotice}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={secSaving || secResetSending}
                  onClick={async () => {
                    setSecError('');
                    setSecNotice('');
                    if (secPassword.length < 6) {
                      setSecError(
                        tr(
                          language,
                          'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
                          'Password must be at least 6 characters.',
                          'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।'
                        )
                      );
                      return;
                    }
                    if (secPassword !== secConfirm) {
                      setSecError(
                        tr(
                          language,
                          'দুটি পাসওয়ার্ড মেলেনি।',
                          'Passwords do not match.',
                          'दोनों पासवर्ड मेल नहीं खाते।'
                        )
                      );
                      return;
                    }
                    setSecSaving(true);
                    try {
                      await saveOrUpdateAccountPassword(secPassword);
                      setPasswordLinked(true);
                      setSecPassword('');
                      setSecConfirm('');
                      setSecNotice(
                        tr(
                          language,
                          'পাসওয়ার্ড স্থায়ীভাবে সেভ হয়েছে! এখন থেকে মোবাইল নম্বর + পাসওয়ার্ড দিয়েও লগইন করতে পারবেন।',
                          'Password saved permanently! You can now sign in with your Mobile No + Password.',
                          'पासवर्ड स्थायी रूप से सेव हो गया! अब आप मोबाइल नंबर + पासवर्ड से भी लॉगिन कर सकते हैं।'
                        )
                      );
                    } catch (err: any) {
                      const code = String(err?.code || '');
                      if (code.includes('requires-recent-login')) {
                        setSecError(
                          tr(
                            language,
                            'নিরাপত্তার জন্য পাসওয়ার্ড পরিবর্তনের আগে আপনার Gmail-এ রিসেট লিংক পাঠিয়ে পরিবর্তন করুন অথবা একবার পুনরায় লগইন করুন।',
                            'For security, please use "Send Gmail Password Reset Link" below or re-sign in once to update your password.',
                            'सुरक्षा के लिए नीचे "Gmail पासवर्ड रीसेट लिंक भेजें" का उपयोग करें या एक बार पुनः लॉगिन करें।'
                          )
                        );
                      } else if (code.includes('operation-not-allowed')) {
                        setSecError(
                          tr(
                            language,
                            'Firebase Authentication-এ Email/Password চালু করা হয়নি।',
                            'Enable Email/Password sign-in in Firebase Console to activate password login.',
                            'Firebase Console में Email/Password साइन-इन चालू करें।'
                          )
                        );
                      } else {
                        setSecError(err?.message || 'Failed to save password');
                      }
                    } finally {
                      setSecSaving(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold rounded-xl hover:opacity-90 cursor-pointer disabled:opacity-60"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {secSaving
                    ? '...'
                    : passwordLinked
                      ? tr(language, 'পাসওয়ার্ড আপডেট করুন', 'Update Password', 'पासवर्ड अपडेट करें')
                      : tr(language, 'পাসওয়ার্ড সেভ করুন', 'Save Password', 'पासवर्ड सेव करें')}
                </button>

                {(auth.currentUser?.email || user.email) && (
                  <button
                    type="button"
                    disabled={secResetSending || secSaving}
                    onClick={async () => {
                      const targetEmail = auth.currentUser?.email || user.email || '';
                      if (!targetEmail) return;
                      setSecError('');
                      setSecNotice('');
                      setSecResetSending(true);
                      try {
                        await sendGmailPasswordReset(targetEmail);
                        setSecNotice(
                          tr(
                            language,
                            `আপনার Gmail-এ (${targetEmail}) পাসওয়ার্ড রিসেট ভেরিফিকেশন মেসেজ পাঠানো হয়েছে। ইনবক্স/স্প্যাম চেক করুন।`,
                            `Password reset verification email sent to ${targetEmail}. Check your Gmail inbox or spam folder.`,
                            `आपके Gmail (${targetEmail}) पर पासवर्ड रीसेट सत्यापन संदेश भेजा गया है।`
                          )
                        );
                      } catch (err: any) {
                        setSecError(err?.message || 'Failed to send Gmail password reset email');
                      } finally {
                        setSecResetSending(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-60"
                  >
                    <Mail className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    {secResetSending
                      ? '...'
                      : tr(
                          language,
                          'Gmail-এ পাসওয়ার্ড রিসেট লিংক পাঠান',
                          'Send Gmail Reset Link',
                          'Gmail पर रीसेट लिंक भेजें'
                        )}
                  </button>
                )}
              </div>
            </div>

            {/* Orders Overview directly in Profile */}
            <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {tr(
                      language,
                      `আমার অর্ডার, পেমেন্ট ও ট্র্যাক অর্ডার (${orders.length})`,
                      `My Orders, Payments & Track Order (${orders.length})`,
                      `मेरे ऑर्डर, पेमेंट और ऑर्डर ट्रैक (${orders.length})`
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      language,
                      'Shop Owner অর্ডার কনফার্ম করেছেন কিনা, পেমেন্ট স্ট্যাটাস এবং লাইভ ডেলিভারি ট্র্যাক দেখুন',
                      'Check Shop Owner confirmation, payment verification & live order tracking',
                      'दुकानदार की पुष्टि, पेमेंट सत्यापन और लाइव डिलीवरी ट्रैकिंग देखें'
                    )}
                  </p>
                </div>
                {orders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTab('history')}
                    className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                  >
                    {tr(language, 'সব অর্ডার দেখুন →', 'View All Orders →', 'सभी ऑर्डर देखें →')}
                  </button>
                )}
              </div>

              {orders.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-center">
                  {tr(
                    language,
                    'আপনি এখনো কোনো অর্ডার করেননি।',
                    'No orders placed yet.',
                    'आपने अभी तक कोई ऑर्डर नहीं किया है।'
                  )}
                </p>
              ) : (
                <div className="space-y-3">{orders.map((ord, idx) => renderOrderCard(ord, idx))}</div>
              )}
            </div>

            <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>
                    {tr(
                      language,
                      'Acarts নীতিমালা ও যোগাযোগ (৫টি আলাদা পলিসি)',
                      'Acarts Policies & Contact Us (5 Separate Policies)',
                      'Acarts नीतियाँ और संपर्क (5 अलग नीतियाँ)'
                    )}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    language,
                    '১. Return Policy · ২. Refund Policy · ৩. Privacy Policy · ৪. Disclaimer · ৫. About Us & Contact',
                    '1. Return Policy · 2. Refund Policy · 3. Privacy Policy · 4. Disclaimer · 5. About Us & Contact',
                    '1. रिटर्न पॉलिसी · 2. रिफंड पॉलिसी · 3. प्राइवेसी पॉलिसी · 4. डिस्क्लेमर · 5. हमारे बारे में व संपर्क'
                  )}
                </p>
              </div>
              <PolicyGuideContent
                lang={language}
                activeSection={policySection}
                onSelectSection={setPolicySection}
                audience="both"
              />
            </div>
          </div>
        )}

        {/* Dedicated Policies Tab */}
        {tab === 'policies' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {tr(
                  language,
                  'Acarts — সম্পূর্ণ নীতিমালা ও যোগাযোগ',
                  'Acarts — Policies, Disclaimer & Contact Us',
                  'Acarts — संपूर्ण नीतियाँ और संपर्क'
                )}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  language,
                  'কাস্টমার এবং দোকানদার উভয়ের জন্য সহজ পয়েন্ট আকারে সমস্ত নিয়মাবলী',
                  'Detailed point-by-point guide for both Customers and Shop Owners',
                  'ग्राहकों और दुकानदारों दोनों के लिए बिंदुवार स्पष्ट नियम'
                )}
              </p>
            </div>
            <PolicyGuideContent
              lang={language}
              activeSection={policySection}
              onSelectSection={setPolicySection}
              audience="both"
            />
          </div>
        )}

        {/* Delivery Address & Map Location */}
        {tab === 'address' && (
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {t(language, 'addressLocation')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t(language, 'pinLabel')}
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={pinCode}
                  onChange={(e) => {
                    dirtyProfileRef.current = true;
                    setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  }}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t(language, 'areaLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={areaName}
                  onChange={(e) => {
                    dirtyProfileRef.current = true;
                    setAreaName(e.target.value);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t(language, 'addressLabel')}
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => {
                  dirtyProfileRef.current = true;
                  setAddress(e.target.value);
                }}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>
            <MapLocationWidget
              language={language}
              lat={coords.lat}
              lng={coords.lng}
              interactive={true}
              onChange={(nextCoords) => {
                dirtyProfileRef.current = true;
                setCoords(nextCoords);
              }}
              heightClass="h-56"
              gpsButtonLabel={t(language, 'useCurrentLocation')}
              directionsLabel={t(language, 'getDirections')}
            />
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
            >
              {saving ? '...' : t(language, 'saveChanges')}
            </button>
          </form>
        )}

        {/* Language & Day/Night Theme */}
        {tab === 'language' && (
          <div className="space-y-6">
            <div className="space-y-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {tr(
                    language,
                    'অ্যাপ থিম: ডে মোড / নাইট মোড',
                    'App Appearance: Day / Night Mode',
                    'ऐप थीम: डे मोड / नाइट मोड'
                  )}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    language,
                    'পুরো অ্যাপ এবং লগইন পেজ আপনার পছন্দমতো দিনের সাদা বা রাতের ডার্ক মোডে চালান।',
                    'Switch the entire app between bright Day Mode and eye-friendly Night Mode.',
                    'पूरे ऐप और लॉगिन पेज को अपनी पसंद के डे या नाइट मोड में चलाएं।'
                  )}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onThemeChange('light');
                    setNotice(
                      tr(
                        language,
                        'ডে মোড (Day Mode) চালু হয়েছে',
                        'Switched to Day Mode',
                        'डे मोड चालू हो गया'
                      )
                    );
                  }}
                  className={`p-4 rounded-xl border text-left transition-colors flex items-center gap-3 cursor-pointer ${
                    theme === 'light'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-slate-900 dark:text-amber-100 ring-2 ring-amber-400/20'
                      : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <Sun className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold">
                      {tr(language, 'ডে মোড (Day Mode)', 'Day Mode (Light)', 'डे मोड (Day Mode)')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {tr(
                        language,
                        'উজ্জ্বল সাদা ব্যাকগ্রাউন্ড',
                        'Bright & crisp daylight theme',
                        'उज्ज्वल सफेद बैकग्राउंड (दिन के लिए)'
                      )}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onThemeChange('dark');
                    setNotice(
                      tr(
                        language,
                        'নাইট মোড (Night Mode) চালু হয়েছে',
                        'Switched to Night Mode',
                        'नाइट मोड चालू हो गया'
                      )
                    );
                  }}
                  className={`p-4 rounded-xl border text-left transition-colors flex items-center gap-3 cursor-pointer ${
                    theme === 'dark'
                      ? 'bg-indigo-950/70 border-indigo-500 text-white ring-2 ring-indigo-500/30'
                      : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                    <Moon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold">
                      {tr(language, 'নাইট মোড (Night Mode)', 'Night Mode (Dark)', 'नाइट मोड (Night Mode)')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {tr(
                        language,
                        'রাতের জন্য চোখের আরামদায়ক ডার্ক মোড',
                        'Low-glare dark mode for night',
                        'रात के लिए आंखों को आरामदायक डार्क मोड'
                      )}
                    </p>
                  </div>
                </button>
              </div>
            </div>

            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {t(language, 'languageSetting')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(
                    language,
                    'বাংলা, ইংরেজি ও হিন্দিসহ ভারতের সব রাজ্যের ভাষা বেছে নিন',
                    'Select Bengali, English, Hindi or any Indian state language',
                    'बांग्ला, अंग्रेज़ी, हिंदी सहित भारत के सभी राज्यों की भाषा चुनें'
                  )}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                {INDIAN_LANGUAGES.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={async () => {
                      onLanguageChange(opt.code);
                      try {
                        const updated = await updateMyProfile(user.id, { language: opt.code });
                        onUserUpdated(updated);
                        setNotice(
                          tr(
                            opt.code,
                            'ভাষা সফলভাবে পরিবর্তন হয়েছে',
                            'Language updated',
                            'भाषा सफलतापूर्वक बदल दी गई है'
                          )
                        );
                      } catch {
                        // Local language state still persists
                      }
                    }}
                    className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      language === opt.code
                        ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-700 dark:border-blue-500 text-blue-900 dark:text-blue-200 ring-1 ring-blue-600/20'
                        : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold">{opt.label}</p>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {opt.englishName}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {opt.states}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
