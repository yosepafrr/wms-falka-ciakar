-- WMS-039: PIC Hanca membagikan potongan ke penjahit, PIC Finishing memeriksa hasil jahitan.
alter type public.profile_role add value if not exists 'pic_hanca';
alter type public.profile_role add value if not exists 'pic_finishing';
