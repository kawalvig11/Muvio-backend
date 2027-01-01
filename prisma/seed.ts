import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
const db=new PrismaClient();
async function main(){const email=process.env.ADMIN_EMAIL;const password=process.env.ADMIN_INITIAL_PASSWORD;if(!email||!password){console.log('ADMIN_EMAIL/ADMIN_INITIAL_PASSWORD not set; skipping admin seed');return;}if(password.length<14)throw new Error('Initial admin password must be at least 14 characters');const passwordHash=await bcrypt.hash(password,12);await db.user.upsert({where:{email:email.toLowerCase()},update:{},create:{email:email.toLowerCase(),passwordHash,displayName:'MUVIO Administrator',role:'SUPER_ADMIN',emailVerified:true,profiles:{create:{name:'Admin'}}}});console.log('Initial administrator ensured');}
main().finally(()=>db.$disconnect());
