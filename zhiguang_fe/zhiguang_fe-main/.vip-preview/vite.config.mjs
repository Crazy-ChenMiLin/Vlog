import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const src = fileURLToPath(new URL('../src', import.meta.url));
export default defineConfig({root:here,plugins:[react()],resolve:{alias:[{find:'@/context/AuthContext',replacement:here+'auth.js'},{find:'@/services/apiClient',replacement:here+'api.js'},{find:'@',replacement:src}]},server:{host:'127.0.0.1',port:5178,strictPort:true,fs:{allow:[fileURLToPath(new URL('..',import.meta.url))]}}});