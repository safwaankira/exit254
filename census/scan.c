// Streams one Stellar history-archive bucket and prints every contract program and contract instance in it.
// usage: scan <bucket.xdr.gz> <0 live | 1 archived> <code.out> <instances.out>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <zlib.h>
// The caller reads buckets newest first and keeps the first copy of each entry.
static uint32_t u(const uint8_t*p){return p[0]<<24|p[1]<<16|p[2]<<8|p[3];}
static void hex(FILE*f,const uint8_t*p,size_t n){static const char*h="0123456789abcdef";for(size_t i=0;i<n;i++){fputc(h[p[i]>>4],f);fputc(h[p[i]&15],f);}}
int main(int c,char**v){gzFile g=gzopen(v[1],"rb");gzbuffer(g,1<<20);int hot=atoi(v[2]);FILE*C=fopen(v[3],"a"),*I=fopen(v[4],"a");
 size_t cap=1<<20;uint8_t*b=malloc(cap),m[4];uint64_t n=0,nc=0,ni=0,nd=0;
 while(gzread(g,m,4)==4){uint32_t L=u(m)&0x7fffffff;if(L>cap){cap=L;b=realloc(b,cap);}if(gzread(g,b,L)!=(int)L){puts("short");return 1;}n++;
  int32_t t=u(b);int live=hot?(t==0):(t==0||t==2);
  int dead=hot?(t==1):(t==1);
  if(live){uint8_t*e=b+4;uint32_t ty=u(e+4);uint8_t*d=e+8;
   if(ty==7){int ext=u(d);d+=4;if(ext==1)d+=48;fprintf(C,"L ");hex(C,d,32);uint32_t len=u(d+32);fprintf(C," %u %u ",u(e),len);hex(C,d+36,len);fputc('\n',C);nc++;}
   else if(ty==6){/*ext*/d+=4;if(u(d)==1&&u(d+36)==20){fprintf(I,"L ");hex(I,d+4,32);fprintf(I," %u ",u(e));uint8_t*val=d+44;hex(I,val,b+L-val);fputc('\n',I);ni++;}}
  }else if(dead){uint8_t*k=b+4;uint32_t ty=u(k);
   if(ty==7){fprintf(C,"D ");hex(C,k+4,32);fputs(" 0 0 \n",C);nd++;}
   else if(ty==6&&u(k+4)==1&&u(k+40)==20){fprintf(I,"D ");hex(I,k+8,32);fputs(" 0 \n",I);nd++;}}
 }
 printf("%s records=%llu code=%llu inst=%llu dead=%llu\n",v[1],(unsigned long long)n,(unsigned long long)nc,(unsigned long long)ni,(unsigned long long)nd);return 0;}
