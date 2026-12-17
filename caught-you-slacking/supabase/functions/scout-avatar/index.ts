import { handleAvatar } from './handler.ts';

Deno.serve((request: Request) => handleAvatar(request, {
  supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
  publicKey: Deno.env.get('SCOUT_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || '',
  cloudName: Deno.env.get('CLOUDINARY_CLOUD_NAME') ?? '',
  apiKey: Deno.env.get('CLOUDINARY_API_KEY') ?? '',
  apiSecret: Deno.env.get('CLOUDINARY_API_SECRET') ?? ''
}));
