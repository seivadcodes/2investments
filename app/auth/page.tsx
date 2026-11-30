'use client';
import { Suspense, useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase';
import { Mail, Lock, User, Gift, Copy, CheckCircle, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const EMAIL_KEY = 'psk.email';

function AuthContent() {
  const supabase = createClient();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-up');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [detectedRef, setDetectedRef] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // referral from ?ref=XXXX
  useEffect(() => {
    const ref = searchParams?.get('ref');
    if(ref){
      setDetectedRef(ref.toUpperCase());
      setReferralCode(ref.toUpperCase());
      setMode('sign-up');
    }
  }, [searchParams]);

  // returning user
  useEffect(() => {
    const saved = localStorage.getItem(EMAIL_KEY);
    if(saved){ setEmail(saved); setMode('sign-in'); }
  }, []);

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEmail(e.target.value);
    if(e.target.value.includes('@')) localStorage.setItem(EMAIL_KEY, e.target.value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSuccess(''); setSubmitting(true);
    try {
      if(mode === 'sign-in'){
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if(error) throw error;
        setSuccess('Signed in! Redirecting...');
        router.replace('/surveys');
      } else {
        if(!fullName.trim()) throw new Error('Enter your full name');
        const ref = referralCode.trim().toUpperCase() || detectedRef || null;
        const { data, error } = await supabase.auth.signUp({
          email, password,
          options: { data: { full_name: fullName, referral_code: ref } }
        });
        if(error) throw error;
        // create profile row for M-Pesa
        if(data.user){
          await supabase.from('profiles').insert({
            id: data.user.id,
            full_name: fullName,
            referral_code: ref
          });
        }
        setSuccess('Account created! Check email to confirm, then sign in.');
        setMode('sign-in');
      }
    } catch(err:any){
      setError(err.message || 'Auth failed');
    } finally { setSubmitting(false); }
  };

  return (
    <div className="min-h-screen bg-[#f8f9fb] flex items-center justify-center p-4">
      <motion.div initial={{y:20,opacity:0}} animate={{y:0,opacity:1}} className="bg-white rounded- shadow-xl border border-gray-100 max-w-md w-full overflow-hidden">
        <div className="bg-black p-6 text-center">
          <h1 className="text-xl font-bold text-white">Paid Surveys Kenya</h1>
          <p className="text-gray-400 text- mt-1">{mode==='sign-in'?'Welcome back, earn KES today':'Join & earn M-Pesa for surveys'}</p>
        </div>

        <div className="p-6">
          <AnimatePresence mode="wait">
            {error && <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl flex gap-2 text-sm text-red-700"><AlertCircle className="w-4 h-4 mt-0.5"/>{error}</div>}
            {success && <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-xl flex gap-2 text-sm text-green-700"><CheckCircle className="w-4 h-4 mt-0.5"/>{success}</div>}
          </AnimatePresence>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode==='sign-up' && (
              <>
                <div>
                  <label className="text- font-medium text-black">Full Name</label>
                  <div className="relative mt-1">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"/>
                    <input value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="John Mwangi" required className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-xl bg-white text-black placeholder:text-gray-400 text-sm focus:border-black outline-none"/>
                  </div>
                </div>
                <div>
                  <label className="text- font-medium text-black">Referral <span className="text-gray-400 font-normal">(optional)</span></label>
                  <div className="relative mt-1">
                    <Gift className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"/>
                    <input value={referralCode} onChange={e=>setReferralCode(e.target.value.toUpperCase())} placeholder="REF-XXXX" className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-xl bg-white text-black text-sm uppercase"/>
                  </div>
                  {detectedRef && <p className="text- text-green-600 mt-1">Detected from link: <b>{detectedRef}</b></p>}
                </div>
              </>
            )}
            <div>
              <label className="text- font-medium text-black">Email</label>
              <div className="relative mt-1">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"/>
                <input type="email" value={email} onChange={handleEmailChange} required className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-xl bg-white text-black placeholder:text-gray-400 text-sm focus:border-black outline-none"/>
              </div>
            </div>
            <div>
              <label className="text- font-medium text-black">Password</label>
              <div className="relative mt-1">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"/>
                <input type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={6} className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-xl bg-white text-black placeholder:text-gray-400 text-sm focus:border-black outline-none"/>
              </div>
            </div>

            <button disabled={submitting} className="w-full py-3.5 rounded-xl font-bold text-white bg-black hover:bg-gray-900 disabled:bg-gray-300">
              {submitting ? 'Processing...' : mode==='sign-in' ? 'Sign In & Start Earning' : 'Create Account - Earn KES 50 Bonus'}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button onClick={()=>{setMode(mode==='sign-in'?'sign-up':'sign-in'); setError(''); setSuccess('');}} className="text- text-gray-600 hover:text-black">
              {mode==='sign-in' ? "No account? Join Paid Surveys Kenya" : "Have account? Sign in"}
            </button>
          </div>

          <p className="text- text-gray-400 text-center mt-6">M-Pesa payouts • KES 20-50 per survey • No fees</p>
        </div>
      </motion.div>
    </div>
  );
}

export default function AuthPage(){
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Loading...</div>}>
      <AuthContent />
    </Suspense>
  );
}