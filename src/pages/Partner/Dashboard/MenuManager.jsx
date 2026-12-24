import { showLinkedAddons, showMenuStock } from '../../../menuFeatures';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  ChevronDown,
  Plus, 
  Image as ImageIcon, 
  X, 
  Upload, 
  UtensilsCrossed, 
  Video, 
  Trash2, 
  Pencil, 
  ToggleLeft, 
  ToggleRight, 
  EyeOff,
  Play, 
  Layers, 
  Check, 
  Sparkles, 
  Search,
  ExternalLink,
  LoaderCircle,
  Bookmark
} from 'lucide-react';
import { supabase } from '../../../supabaseClient';
import { uploadToCloudinary } from '../../../utils/cloudinary';
import { deleteBunnyVideo } from '../../../utils/bunnyStream';
import { deleteMuxVideo, discardMuxUpload, uploadVideoToMux } from '../../../utils/muxVideo';
import AdaptiveVideo from '../../../components/AdaptiveVideo';

async function cleanUpReelVideos(reels, provider, deleteVideo) {
  const deletions = await Promise.allSettled((reels || [])
    .filter(reel => reel.video_provider === provider && reel.provider_video_id)
    .map(reel => deleteVideo(reel.provider_video_id)));
  for (const deletion of deletions) {
    if (deletion.status === 'rejected') console.warn(`Could not clean up a ${provider} video:`, deletion.reason);
  }
}

function compareReelDates(a, b) {
  return (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0) || String(a.id).localeCompare(String(b.id));
}

function getMenuVideo(item) {
  const reels = item.reels || [];
  const selected = reels.find(reel => reel.id === item.menu_reel_id);
  if (selected) return selected;
  return reels.reduce((first, reel) => !first || compareReelDates(reel, first) > 0 ? reel : first, null);
}

function getSwiggyDishSearchUrl(restaurantUrl, dishName) {
  const name = dishName.trim();
  if (!restaurantUrl || !name) return '';
  try {
    const parsed = new URL(restaurantUrl);
    if (!['swiggy.com', 'www.swiggy.com'].includes(parsed.hostname)) return '';
    const restaurantId = /^\/menu\/(\d+)(?:\/|$)/.exec(parsed.pathname)?.[1]
      ?? /-rest(\d+)(?:\/|$)/.exec(parsed.pathname)?.[1];
    return restaurantId ? `https://www.swiggy.com/menu/${restaurantId}?query=${encodeURIComponent(name)}` : '';
  } catch {
    return '';
  }
}

const MenuManager = ({ user, adminRestaurantId, showDishUploads = false }) => {
  const navigate = useNavigate();
  const [menuItems, setMenuItems] = useState([]);
  const [menuView, setMenuView] = useState(adminRestaurantId ? 'all' : 'menu');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedDishId, setSelectedDishId] = useState(null);
  const [savingMenuVideos, setSavingMenuVideos] = useState(new Set());
  const pendingMenuVideos = useRef(new Set());
  const [menuVideoError, setMenuVideoError] = useState('');
  const [categories, setCategories] = useState([]);
  const [partnerAddons, setPartnerAddons] = useState([]);
  const [swiggyRestaurantUrl, setSwiggyRestaurantUrl] = useState('');
  const [selectedAddonIds, setSelectedAddonIds] = useState([]);
  const [addonSearchTerm, setAddonSearchTerm] = useState('');
  const [loadingEditId, setLoadingEditId] = useState(null);

  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editItem, setEditItem] = useState(null); 
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [deletingItemId, setDeletingItemId] = useState(null);
  const [previewVideoUrl, setPreviewVideoUrl] = useState(null);
  const [previewImageUrl, setPreviewImageUrl] = useState(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [formData, setFormData] = useState({
    is_on_swiggy: false,
    is_on_zomato: false,
    name: '',
    description: '',
    price: '',
    category_name: '',
    is_veg: true,
    is_in_stock: true
  });
  const [quantities, setQuantities] = useState([]);
  const [imageFile, setImageFile] = useState(null);
  const [videoFiles, setVideoFiles] = useState([]);
  const [existingReels, setExistingReels] = useState([]);
  const [deletedReelIds, setDeletedReelIds] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState('');

  const fetchMenu = async () => {
    setLoading(true);
    try {
      const reelFields = 'id, video_url, video_provider, provider_video_id, thumbnail_url, created_at';
      let { data, error } = await supabase
        .from('menu_items')
        .select(`*, reels(${reelFields}), menu_item_addons(id, addon_id, dish_addons(*))`)
        .eq('partner_id', user.id)
        .order('created_at', { ascending: false });

      if (error) {
        // Graceful fallback if junction table is still being initialized
        const fallback = await supabase
          .from('menu_items')
          .select(`*, reels(${reelFields})`)
          .eq('partner_id', user.id)
          .order('created_at', { ascending: false });
        if (fallback.error) throw fallback.error;
        data = fallback.data;
      }
      setMenuItems((data || []).map(item => {
        const published = (item.reels || []).filter(reel => reel.video_url?.trim());
        published.sort((a, b) => {
          const chosenFirst = Number(b.id === item.menu_reel_id) - Number(a.id === item.menu_reel_id);
          return chosenFirst || compareReelDates(a, b);
        });
        return { ...item, reels: published };
      }));
    } catch (err) {
      console.error("Error fetching menu:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchPartnerAddons = async () => {
    try {
      const { data, error } = await supabase
        .from('dish_addons')
        .select('*')
        .eq('partner_id', user.id)
        .order('name', { ascending: true });
      if (!error && data) {
        setPartnerAddons(data);
      }
    } catch (err) {
      console.error("Error fetching partner addons:", err);
    }
  };

  const fetchCategories = async () => {
    try {
      const { data, error } = await supabase
        .from('dish_categories')
        .select('id, name')
        .order('name', { ascending: true });
      if (error) throw error;
      setCategories(data || []);
      if (data && data.length > 0) {
        setFormData(prev => ({ ...prev, category_name: data[0].name }));
      }
    } catch (err) {
      console.error("Error fetching categories:", err);
    }
  };

  useEffect(() => {
    fetchMenu();
    fetchCategories();
    fetchPartnerAddons();
    setSwiggyRestaurantUrl('');
    supabase.from('partners').select('swiggy_restaurant_url').eq('id', user.id).maybeSingle()
      .then(({ data, error }) => {
        if (error) console.error('Could not fetch Swiggy restaurant link:', error);
        else setSwiggyRestaurantUrl(data?.swiggy_restaurant_url || '');
      });
  }, [user.id]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (previewVideoUrl) {
          setPreviewVideoUrl(null);
        } else if (previewImageUrl) {
          setPreviewImageUrl(null);
        } else if (isModalOpen) {
          resetModal();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewVideoUrl, previewImageUrl, isModalOpen]);

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleImageChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      if (file.size > 5 * 1024 * 1024) { setErrorMsg("Image size should be less than 5MB"); return; }
      setImageFile(file);
      setErrorMsg('');
      setSuccessMsg('');
    }
  };

  const handleVideoChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      const newFiles = Array.from(e.target.files).filter(f => {
        if (f.size > 50 * 1024 * 1024) { setErrorMsg(`${f.name} exceeds 50MB limit`); return false; }
        return true;
      });
      setVideoFiles(prev => [...prev, ...newFiles]);
      setErrorMsg('');
      setSuccessMsg('');
      e.target.value = '';
    }
  };

  const removeVideoFile = (index) => {
    setVideoFiles(prev => prev.filter((_, i) => i !== index));
  };

  const openAddModal = () => {
    setEditItem(null);
    setImageFile(null);
    setVideoFiles([]);
    setErrorMsg('');
    setSuccessMsg('');
    setQuantities([]);
    setSelectedAddonIds([]);
    setAddonSearchTerm('');
    setFormData({ is_on_swiggy: false, is_on_zomato: false, name: '', description: '', price: '', category_name: categories[0]?.name || '', is_veg: true, is_in_stock: true });
    setIsModalOpen(true);
  };

  const openEditModal = async (item) => {
    setLoadingEditId(item.id);
    try {
      setEditItem(item);
      setImageFile(null);
      setVideoFiles([]);
      setDeletedReelIds([]);
      setErrorMsg('');
      setSuccessMsg('');
      setAddonSearchTerm('');
      setFormData({
        name: item.name,
        is_on_swiggy: item.is_on_swiggy === true,
        is_on_zomato: item.is_on_zomato === true,
        description: item.description || '',
        price: item.price,
        category_name: item.category_name,
        is_veg: item.is_veg,
        is_in_stock: item.is_in_stock !== false
      });
      setQuantities(item.quantities || []);

      // Fetch linked addons and saved reels in parallel
      const [addonsRes, reelsRes] = await Promise.all([
        supabase.from('menu_item_addons').select('addon_id').eq('menu_item_id', item.id),
        showDishUploads ? supabase.from('reels').select('id, video_url, video_provider, provider_video_id, thumbnail_url').eq('menu_item_id', item.id) : null
      ]);

      if (addonsRes.data && addonsRes.data.length > 0) {
        setSelectedAddonIds(addonsRes.data.map(l => l.addon_id));
      } else if (item.menu_item_addons && Array.isArray(item.menu_item_addons)) {
        setSelectedAddonIds(item.menu_item_addons.map(a => a.addon_id || a.dish_addons?.id).filter(Boolean));
      } else {
        setSelectedAddonIds([]);
      }

      setExistingReels(reelsRes?.data ?? item.reels ?? []);
      setIsModalOpen(true);
    } catch (err) {
      console.error("Error opening edit modal:", err);
      setIsModalOpen(true);
    } finally {
      setLoadingEditId(null);
    }
  };

  const resetModal = () => {
    setIsModalOpen(false);
    setEditItem(null);
    setErrorMsg('');
    setSuccessMsg('');
    setImageFile(null);
    setVideoFiles([]);
    setExistingReels([]);
    setDeletedReelIds([]);
    setQuantities([]);
    setSelectedAddonIds([]);
    setAddonSearchTerm('');
    setFormData({ is_on_swiggy: false, is_on_zomato: false, name: '', description: '', price: '', category_name: categories[0]?.name || '', is_veg: true, is_in_stock: true });
  };

  const toggleAddonSelection = (addonId) => {
    setSelectedAddonIds(prev => 
      prev.includes(addonId) 
        ? prev.filter(id => id !== addonId) 
        : [...prev, addonId]
    );
  };

  const addQuantityRow = () => setQuantities(prev => [...prev, { name: '', price: '' }]);
  const removeQuantityRow = (i) => setQuantities(prev => prev.filter((_, idx) => idx !== i));
  const updateQuantityRow = (i, field, value) => setQuantities(prev => prev.map((q, idx) => idx === i ? { ...q, [field]: value } : q));

  // Toggle stock availability
  const handleToggleStock = async (item) => {
    const currentStock = item.is_in_stock !== false;
    const newStock = !currentStock;

    // Optimistic UI update
    setMenuItems(prev => prev.map(m => m.id === item.id ? { ...m, is_in_stock: newStock } : m));

    try {
      const { error } = await supabase
        .from('menu_items')
        .update({ is_in_stock: newStock })
        .eq('id', item.id);

      if (error) {
        if (error.code === 'PGRST204' || error.message?.includes('is_in_stock')) {
          console.warn("Database column 'is_in_stock' missing in Supabase.");
          setErrorMsg("Column 'is_in_stock' missing in database. Please run the migration SQL in Supabase SQL Editor: ALTER TABLE menu_items ADD COLUMN is_in_stock BOOLEAN DEFAULT TRUE;");
        }
        throw error;
      }
    } catch (err) {
      console.error("Toggle stock error:", err);
      // Revert optimistic update
      setMenuItems(prev => prev.map(m => m.id === item.id ? { ...m, is_in_stock: currentStock } : m));
    }
  };

  // Toggle availability (Feed Visibility)
  const handleToggleAvailability = async (item) => {
    try {
      const { error } = await supabase
        .from('menu_items')
        .update({ is_available: !item.is_available })
        .eq('id', item.id);
      if (error) throw error;
      setMenuItems(prev => prev.map(m => m.id === item.id ? { ...m, is_available: !m.is_available } : m));
    } catch (err) {
      console.error("Toggle error:", err);
    }
  };

  // Delete dish + its reel
  const handleDelete = async (itemId) => {
    if (deletingItemId) return;
    setDeletingItemId(itemId);
    try {
      const { data: reelsToDelete, error: reelsError } = await supabase
        .from('reels')
        .select('video_provider, provider_video_id')
        .eq('menu_item_id', itemId);
      if (reelsError) throw reelsError;
      // Bunny cleanup needs the reel row for authorization. A provider failure
      // must still allow the reel to be removed from the menu.
      await cleanUpReelVideos(reelsToDelete, 'bunny', deleteBunnyVideo);
      const { error: deleteReelsError } = await supabase.from('reels').delete().eq('menu_item_id', itemId);
      if (deleteReelsError) throw deleteReelsError;
      await cleanUpReelVideos(reelsToDelete, 'mux', assetId => deleteMuxVideo(assetId, adminRestaurantId));
      // Delete menu item
      const { error } = await supabase.from('menu_items').delete().eq('id', itemId);
      if (error) throw error;
      setMenuItems(prev => prev.filter(m => m.id !== itemId));
      setDeleteConfirmId(null);
    } catch (err) {
      console.error("Delete error:", err);
    } finally {
      setDeletingItemId(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const isAddMore = e.nativeEvent.submitter?.name === 'save_and_add';

    const isAddMode = !editItem;

    if (showDishUploads && isAddMode) {
      if (!imageFile) { setErrorMsg("Dish photo is required."); return; }
      if (videoFiles.length === 0) { setErrorMsg("At least one dish reel is required."); return; }
    }

    setIsSubmitting(true);
    setUploadProgress(0);
    setUploadStage('');
    setErrorMsg('');
    setSuccessMsg('');
    const newVideos = [];
    let videosPersisted = false;

    try {
      const selectedCategory = categories.find(c => c.name === formData.category_name);
      const categoryId = selectedCategory ? selectedCategory.id : null;

      const imageUrl = showDishUploads && imageFile
        ? await uploadToCloudinary(imageFile, 'image')
        : editItem?.image_url || null;
      for (let index = 0; showDishUploads && index < videoFiles.length; index += 1) {
        const updateProgress = (stage, progress) => {
          const stageOffset = stage === 'uploading' ? 0 : 80;
          const stageWeight = stage === 'uploading' ? 80 : 20;
          const currentVideoProgress = stageOffset + ((Math.min(100, progress) / 100) * stageWeight);
          setUploadProgress(Math.min(99, Math.round(((index + (currentVideoProgress / 100)) / videoFiles.length) * 100)));
          setUploadStage(stage);
        };
        newVideos.push(await uploadVideoToMux(videoFiles[index], {
          restaurantId: adminRestaurantId,
          onUploadProgress: progress => updateProgress('uploading', progress),
          onProcessingProgress: () => updateProgress('processing', 0),
        }));
      }

      setUploadStage('saving');
      if (isAddMode) {
        // INSERT
        const insertPayload = {
          partner_id: user.id,
          category_id: categoryId,
          category_name: formData.category_name,
          name: formData.name,
          description: formData.description,
          price: parseFloat(formData.price),
          is_veg: formData.is_veg,
          is_in_stock: formData.is_in_stock !== false,
          is_on_swiggy: formData.is_on_swiggy,
          is_on_zomato: formData.is_on_zomato,
          ...(showDishUploads ? { image_url: imageUrl } : {}),
          quantities: quantities.filter(q => q.name.trim() && q.price !== '').map(q => ({ name: q.name.trim(), price: parseFloat(q.price) })),
        };

        let { data: menuItem, error: menuError } = await supabase
          .from('menu_items')
          .insert([insertPayload])
          .select()
          .single();

        // Fallback retry if column is_in_stock doesn't exist yet in Supabase schema
        if (menuError && (menuError.code === 'PGRST204' || menuError.message?.includes('is_in_stock'))) {
          console.warn("Retrying insert without is_in_stock until database migration is run");
          const dataWithoutStock = { ...insertPayload };
          delete dataWithoutStock.is_in_stock;
          const retry = await supabase.from('menu_items').insert([dataWithoutStock]).select().single();
          menuItem = retry.data;
          menuError = retry.error;
        }

        if (menuError) throw menuError;

        if (newVideos.length > 0) {
          // Insert all reels — dish data lives on menu_items now,
          // so reels only store the link + video.
          const { error: reelsInsertError } = await supabase.from('reels').insert(newVideos.map(video => ({
            partner_id: user.id,
            menu_item_id: menuItem.id,
            video_url: video.url,
            video_provider: video.provider,
            provider_video_id: video.providerVideoId,
            thumbnail_url: video.thumbnailUrl,
          })));
          if (reelsInsertError) throw reelsInsertError;
        }
        videosPersisted = true;

        // Link selected accompaniments
        if (showLinkedAddons && selectedAddonIds.length > 0) {
          try {
            await supabase.from('menu_item_addons').insert(
              selectedAddonIds.map(addonId => ({
                menu_item_id: menuItem.id,
                addon_id: addonId
              }))
            );
          } catch (addonErr) {
            console.warn("Could not link accompaniments:", addonErr);
          }
        }

      } else {
        // UPDATE menu item
        const updatePayload = {
          category_id: categoryId,
          category_name: formData.category_name,
          name: formData.name,
          description: formData.description,
          price: parseFloat(formData.price),
          is_veg: formData.is_veg,
          ...(showMenuStock ? { is_in_stock: formData.is_in_stock !== false } : {}),
          is_on_swiggy: formData.is_on_swiggy,
          is_on_zomato: formData.is_on_zomato,
          ...(showDishUploads ? { image_url: imageUrl } : {}),
          quantities: quantities.filter(q => q.name.trim() && q.price !== '').map(q => ({ name: q.name.trim(), price: parseFloat(q.price) })),
        };

        let { error: updateError } = await supabase
          .from('menu_items')
          .update(updatePayload)
          .eq('id', editItem.id).select('id').single();

        // Fallback retry if column is_in_stock doesn't exist yet in Supabase schema
        if (updateError && (updateError.code === 'PGRST204' || updateError.message?.includes('is_in_stock'))) {
          console.warn("Retrying update without is_in_stock until database migration is run");
          const updateWithoutStock = { ...updatePayload };
          delete updateWithoutStock.is_in_stock;
          const retry = await supabase.from('menu_items').update(updateWithoutStock).eq('id', editItem.id).select('id').single();
          updateError = retry.error;
        }

        if (updateError) throw updateError;

        // Delete removed reels
        if (showDishUploads && deletedReelIds.length > 0) {
          const { data: removedReels, error: removedReelsError } = await supabase
            .from('reels')
            .select('video_provider, provider_video_id')
            .in('id', deletedReelIds);
          if (removedReelsError) throw removedReelsError;
          await cleanUpReelVideos(removedReels, 'bunny', deleteBunnyVideo);
          const { error: deleteReelsError } = await supabase.from('reels').delete().in('id', deletedReelIds);
          if (deleteReelsError) throw deleteReelsError;
          await cleanUpReelVideos(removedReels, 'mux', assetId => deleteMuxVideo(assetId, adminRestaurantId));
        }
        // Dish metadata (name, price, description, category) lives on menu_items —
        // already updated above. Reels carry no dish data, so nothing to update here.

        // Insert new reels
        if (newVideos.length > 0) {
          const { error: reelsInsertError } = await supabase.from('reels').insert(newVideos.map(video => ({
            partner_id: user.id,
            menu_item_id: editItem.id,
            video_url: video.url,
            video_provider: video.provider,
            provider_video_id: video.providerVideoId,
            thumbnail_url: video.thumbnailUrl,
          })));
          if (reelsInsertError) throw reelsInsertError;
        }
        videosPersisted = true;

        // Sync linked accompaniments
        if (showLinkedAddons) {
          try {
            await supabase.from('menu_item_addons').delete().eq('menu_item_id', editItem.id);
            if (selectedAddonIds.length > 0) {
              await supabase.from('menu_item_addons').insert(
                selectedAddonIds.map(addonId => ({
                  menu_item_id: editItem.id,
                  addon_id: addonId
                }))
              );
            }
          } catch (addonErr) {
            console.warn("Could not sync accompaniments:", addonErr);
          }
        }
      }

      fetchMenu();
      // Dishes without reels are visible in Menu, not the video gallery.
      if (isAddMode) {
        setMenuView('menu');
        setSelectedCategory(null);
        setSelectedDishId(null);
      }
      setUploadProgress(100);
      setUploadStage('saving');

      if (isAddMore) {
        // Keep modal open, clear name/desc/price/files, keep category & veg
        setFormData(prev => ({ ...prev, name: '', description: '', price: '' }));
        setImageFile(null);
        setVideoFiles([]);
        setSuccessMsg(`Successfully added! You can add another dish in ${formData.category_name}.`);
        
        if (showDishUploads) {
          // Reset file inputs manually
          const imageInput = document.getElementById('dishImage');
          if (imageInput) imageInput.value = '';
          const videoInput = document.getElementById('dishVideo');
          if (videoInput) videoInput.value = '';
        }
      } else {
        resetModal();
      }

    } catch (err) {
      console.error("Error saving dish:", err);
      if (!videosPersisted) {
        await Promise.allSettled(newVideos.map(video => discardMuxUpload(video.uploadId, adminRestaurantId)));
      }
      setErrorMsg(err.message || "Failed to save dish.");
    } finally {
      setIsSubmitting(false);
      setUploadStage('');
    }
  };

  const selectMenuVideo = async (item, reel) => {
    if (item.menu_reel_id === reel.id || pendingMenuVideos.current.has(item.id)) return;
    pendingMenuVideos.current.add(item.id);
    setSavingMenuVideos(new Set(pendingMenuVideos.current));
    setMenuVideoError('');
    try {
      const { data, error } = await supabase.from('menu_items')
        .update({ menu_reel_id: reel.id })
        .eq('id', item.id)
        .eq('partner_id', user.id)
        .select('menu_reel_id')
        .single();
      if (error) throw error;

      setMenuItems(current => current.map(dish => dish.id === item.id ? {
        ...dish,
        menu_reel_id: data.menu_reel_id,
        reels: [...dish.reels].sort((a, b) =>
          Number(b.id === data.menu_reel_id) - Number(a.id === data.menu_reel_id) || compareReelDates(a, b)),
      } : dish));
    } catch (error) {
      console.error('Could not select menu video:', error);
      setMenuVideoError(`Could not save the menu video for ${item.name}. Try again.`);
    } finally {
      pendingMenuVideos.current.delete(item.id);
      setSavingMenuVideos(new Set(pendingMenuVideos.current));
    }
  };

  const showAllVideos = menuView === 'all';
  const dishCategory = item => item.category_name?.trim() || 'Uncategorized';
  const allCategories = [...new Set(menuItems.map(dishCategory))].sort((a, b) => a.localeCompare(b));
  const categoryFilter = allCategories.includes(selectedCategory) ? selectedCategory : null;
  const filteredMenuItems = categoryFilter
    ? menuItems.filter(item => dishCategory(item) === categoryFilter)
    : menuItems;
  const getVideos = dishes => dishes.flatMap(item => (item.reels || []).map(reel => ({ item, reel })))
    .sort((a, b) => compareReelDates(a.reel, b.reel));
  const allVideos = getVideos(menuItems);
  const categoryDishes = categoryFilter
    ? filteredMenuItems.filter(item => item.reels?.length).sort((a, b) => a.name.localeCompare(b.name))
    : [];
  const dishFilter = categoryDishes.find(item => item.id === selectedDishId);
  const visibleVideos = dishFilter
    ? getVideos([dishFilter])
    : categoryFilter ? getVideos(filteredMenuItems) : allVideos;

  return (
    <div className="animate-fadeIn pb-10">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-5 sm:mb-6 gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-0.5 sm:mb-1">Menu Management</h1>
          <p className="text-xs sm:text-sm text-slate-500">Manage your restaurant's dishes and pricing.</p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="flex items-center gap-1.5 sm:gap-2 px-3.5 py-2 sm:px-6 sm:py-3 text-xs sm:text-sm md:text-base bg-orange-500 hover:bg-orange-600 active:scale-95 text-white rounded-xl font-bold transition-all shadow-md sm:shadow-lg hover:shadow-orange-500/30 shrink-0"
        >
          <Plus size={16} className="sm:w-5 sm:h-5 shrink-0" />
          <span>Add New Dish</span>
        </button>
      </div>

      <div className="flex gap-2 mb-4" role="group" aria-label="Restaurant menu view">
        {[['all', 'All', allVideos.length], ['menu', 'Menu', menuItems.length]].map(([view, label, count]) => (
          <button
            key={view}
            type="button"
            aria-pressed={menuView === view}
            onClick={() => setMenuView(view)}
            className={`rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${
              menuView === view
                ? 'border-orange-600 bg-orange-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {label} ({count})
          </button>
        ))}
      </div>

      {allCategories.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by food category">
          {[null, ...allCategories].map(category => (
            <button
              key={category === null ? 'all-categories' : `category-${category}`}
              type="button"
              aria-pressed={categoryFilter === category}
              onClick={() => {
                setSelectedCategory(category);
                setSelectedDishId(null);
              }}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                categoryFilter === category ? 'border-orange-200 bg-orange-50 text-orange-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {category ?? 'All categories'}
            </button>
          ))}
        </div>
      )}
      {showAllVideos && categoryDishes.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 pl-3 border-l border-slate-200" role="group" aria-label={`Filter ${categoryFilter} videos by dish`}>
          {[null, ...categoryDishes].map(dish => {
            const selected = dish ? dishFilter?.id === dish.id : !dishFilter;
            return (
              <button
                key={dish ? `dish-${dish.id}` : 'all-dishes'}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedDishId(dish?.id ?? null)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                  selected ? 'border-orange-200 bg-orange-50 text-orange-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {dish?.name ?? 'All items'}
              </button>
            );
          })}
        </div>
      )}
      {showAllVideos && menuVideoError && <p role="alert" className="mb-3 text-sm text-red-700">{menuVideoError}</p>}

      {loading ? (
        <div className="flex justify-center items-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500"></div>
        </div>
      ) : showAllVideos ? (
        visibleVideos.length ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-3.5">
            {visibleVideos.map(({ item, reel }) => {
              const selected = getMenuVideo(item)?.id === reel.id;
              const saving = savingMenuVideos.has(item.id);
              return (
                <div key={reel.id} className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-slate-900">
                  <button
                    type="button"
                    aria-label={`Play ${item.name} video`}
                    onClick={() => setPreviewVideoUrl(reel.video_url)}
                    className="absolute inset-0 w-full text-left text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500"
                  >
                    {reel.thumbnail_url ? (
                      <img src={reel.thumbnail_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center text-slate-400"><Video size={28} /></span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/90 to-transparent p-3 pt-8">
                      <Play size={14} className="shrink-0" />
                      <span className="truncate text-sm font-semibold">{item.name}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Use this ${item.name} video in the menu`}
                    aria-pressed={selected}
                    disabled={saving}
                    title={selected ? 'Selected menu video' : 'Use in menu'}
                    onClick={() => void selectMenuVideo(item, reel)}
                    className={`absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full text-white focus-visible:ring-2 focus-visible:ring-white disabled:opacity-70 ${
                      selected ? 'bg-orange-600' : 'bg-black/65 hover:bg-black/85'
                    }`}
                  >
                    <Bookmark size={17} fill={selected ? 'currentColor' : 'none'} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            {categoryFilter ? `No videos in ${categoryFilter} yet.` : 'No videos for this restaurant yet.'}
          </div>
        )
      ) : menuItems.length === 0 ? (
        <div className="bg-white p-12 rounded-3xl shadow-sm border border-slate-100 flex flex-col items-center justify-center text-center">
          <div className="w-24 h-24 bg-orange-50 rounded-full flex items-center justify-center mb-4">
            <UtensilsCrossed className="text-orange-400" size={40} />
          </div>
          <h3 className="text-2xl font-bold text-slate-900 mb-2">Your menu is empty</h3>
          <p className="text-slate-500 max-w-md mb-6">Start adding your delicious dishes to attract more customers.</p>
          <button
            onClick={openAddModal}
            className="flex items-center gap-2 px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold transition-colors"
          >
            <Plus size={20} />
            Add Your First Dish
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-3.5">
          {filteredMenuItems.map(item => {
            const isInStock = item.is_in_stock !== false;
            const isAvailable = item.is_available;
            const menuVideo = getMenuVideo(item);

            return (
              <div 
                key={item.id} 
                className={`relative group aspect-[4/5] bg-slate-900 rounded-2xl overflow-hidden shadow-sm hover:shadow-xl transition-all ${menuVideo ? 'cursor-pointer' : ''} ${!isAvailable ? 'opacity-60 grayscale-[50%]' : ''}`}
                onClick={menuVideo ? () => setPreviewVideoUrl(menuVideo.video_url) : undefined}
              >
                {/* Background Image or Video */}
                {menuVideo ? (
                  <AdaptiveVideo
                    src={menuVideo.video_url}
                    poster={menuVideo.thumbnail_url || undefined}
                    className="w-full h-full object-cover opacity-80 group-hover:opacity-100 group-hover:scale-105 transition-all duration-700"
                    loop
                    muted
                    playsInline
                    onMouseOver={e => {
                      const playPromise = e.target.play();
                      if (playPromise !== undefined) {
                        playPromise.catch(error => console.log("Auto-play prevented", error));
                      }
                    }}
                    onMouseOut={e => {
                      e.target.pause();
                      e.target.currentTime = 0;
                    }}
                  />
                ) : item.image_url ? (
                  <img src={item.image_url} alt={item.name} className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-700" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-slate-800 text-slate-500">
                    <ImageIcon size={32} />
                  </div>
                )}
                
                {/* Top Badges Bar: Stock Quick-Toggle & Food Type / Status */}
                <div className="absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-1.5 z-10 pointer-events-none">
                  {/* Top Left: Interactive Stock Badge / Toggle Button */}
                  {showMenuStock && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleStock(item);
                      }}
                      className={`pointer-events-auto flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-md backdrop-blur-md transition-all cursor-pointer border active:scale-95 ${
                        isInStock
                          ? 'bg-emerald-500/90 hover:bg-emerald-600 text-white border-emerald-400/30'
                          : 'bg-rose-600/95 hover:bg-rose-700 text-white border-rose-400/40 shadow-rose-900/40 ring-1 ring-rose-500/40'
                      }`}
                      title={isInStock ? "In Stock — Click to mark Out of Stock" : "Out of Stock — Click to mark In Stock"}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isInStock ? 'bg-white' : 'bg-rose-200 animate-pulse'}`} />
                      <span>{isInStock ? 'In Stock' : 'Out'}</span>
                    </button>
                  )}

                  {/* Top Right: Veg indicator, Reel badge & Feed Visibility badge */}
                  <div className="ml-auto flex flex-col gap-1 items-end">
                    <div className="bg-white/90 backdrop-blur-md p-1 rounded-full shadow-md">
                      <div className={`w-2 h-2 rounded-full ${item.is_veg ? 'bg-green-500' : 'bg-red-500'}`}></div>
                    </div>
                    {menuVideo && (
                      <div 
                        className="bg-black/60 backdrop-blur-md p-1 rounded-full shadow-md flex items-center justify-center text-white"
                        title="Reel video available - tap to play"
                      >
                        <Video size={11} />
                      </div>
                    )}
                    {!isAvailable && (
                      <div 
                        className="bg-white/90 backdrop-blur-md p-1 rounded-full shadow-md flex items-center justify-center text-slate-500"
                        title="Hidden from feed"
                      >
                        <EyeOff size={11} />
                      </div>
                    )}
                  </div>
                </div>

                {/* Overlay Gradient */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent pointer-events-none flex flex-col justify-end p-2.5 sm:p-3">
                  {/* Details Overlay */}
                  <div className="pointer-events-auto">
                    <div className="text-orange-400 font-black text-[9px] uppercase tracking-wider mb-0.5">{item.category_name}</div>
                    <h3 className="text-white font-bold text-sm leading-tight mb-0.5 drop-shadow-md truncate" title={item.name}>{item.name}</h3>
                    {item.description && item.description.trim() !== '-' && (
                      <p className="text-white/70 text-[10px] leading-snug mb-1 line-clamp-1">{item.description}</p>
                    )}
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <div className="bg-orange-500 text-white font-bold px-2 py-0.5 rounded-md w-max text-xs shadow-md shadow-orange-500/20">
                        ₹{item.price}
                      </div>
                      {showLinkedAddons && item.menu_item_addons && item.menu_item_addons.length > 0 && (
                        <div className="inline-flex items-center gap-1 bg-white/20 backdrop-blur-md px-1.5 py-0.5 rounded-md text-[9px] font-bold text-orange-200 border border-white/10">
                          <Layers size={9} />
                          <span>{item.menu_item_addons.length} Add-on{item.menu_item_addons.length > 1 ? 's' : ''}</span>
                        </div>
                      )}
                    </div>

                    {/* Delete Confirmation Inline */}
                    {deleteConfirmId === item.id ? (
                      <div 
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-col gap-1.5 mb-1 animate-fadeIn bg-black/95 p-2 rounded-xl backdrop-blur-md border border-rose-500/40 shadow-xl"
                      >
                        <p className="text-white text-[10px] font-bold text-center">Delete this dish?</p>
                        <div className="flex gap-1.5">
                          <button 
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleDelete(item.id); }} 
                            disabled={deletingItemId === item.id}
                            className="flex-1 py-1 bg-red-600 hover:bg-red-700 active:bg-red-800 disabled:bg-red-500/70 disabled:cursor-wait text-white text-[10px] font-bold rounded-lg transition-colors shadow flex items-center justify-center gap-1"
                          >
                            {deletingItemId === item.id ? <><LoaderCircle size={11} className="animate-spin" /> Deleting…</> : 'Yes'}
                          </button>
                          <button 
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(null); }} 
                            disabled={deletingItemId === item.id}
                            className="flex-1 py-1 bg-white/20 hover:bg-white/30 active:bg-white/40 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[10px] font-bold rounded-lg transition-colors"
                          >
                            No
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Keep the available actions evenly spaced. */
                      <div className={`grid ${showMenuStock ? 'grid-cols-4' : 'grid-cols-3'} gap-1 opacity-100 translate-y-0 md:opacity-0 md:group-hover:opacity-100 md:translate-y-1 md:group-hover:translate-y-0 transition-all duration-300`}>
                        {/* Edit Dish */}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); openEditModal(item); }}
                          disabled={loadingEditId === item.id}
                          className="py-1 px-1 rounded-lg bg-white/20 hover:bg-white/30 active:bg-white/40 backdrop-blur-md text-white border border-white/10 transition-colors flex flex-col items-center justify-center gap-0.5"
                          title="Edit Dish"
                        >
                          {loadingEditId === item.id ? (
                            <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                          ) : (
                            <Pencil size={11} className="shrink-0" />
                          )}
                          <span className="text-[8px] font-bold uppercase tracking-wider text-slate-100">Edit</span>
                        </button>

                        {/* Stock Toggle Button */}
                        {showMenuStock && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); handleToggleStock(item); }}
                            className={`py-1 px-1 rounded-lg backdrop-blur-md text-white border transition-colors flex flex-col items-center justify-center gap-0.5 ${
                              isInStock
                                ? 'bg-emerald-600/90 hover:bg-emerald-600 active:bg-emerald-700 border-emerald-400/20'
                                : 'bg-rose-600/90 hover:bg-rose-600 active:bg-rose-700 border-rose-400/20'
                            }`}
                            title={isInStock ? "Stock: In Stock (Click to mark Out of Stock)" : "Stock: Out of Stock (Click to mark In Stock)"}
                          >
                            {isInStock ? <ToggleRight size={12} className="shrink-0" /> : <ToggleLeft size={12} className="shrink-0" />}
                            <span className="text-[8px] font-bold uppercase tracking-wider text-white">Stock</span>
                          </button>
                        )}

                        {/* Feed Visibility Toggle Button */}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleToggleAvailability(item); }}
                          className={`py-1 px-1 rounded-lg backdrop-blur-md text-white border transition-colors flex flex-col items-center justify-center gap-0.5 ${
                            isAvailable 
                              ? 'bg-blue-600/90 hover:bg-blue-600 active:bg-blue-700 border-blue-400/20' 
                              : 'bg-slate-700/90 hover:bg-slate-700 active:bg-slate-800 border-slate-500/20 text-slate-300'
                          }`}
                          title={isAvailable ? "Feed: Visible (Click to hide from feed)" : "Feed: Hidden (Click to show in feed)"}
                        >
                          {isAvailable ? <ToggleRight size={12} className="shrink-0" /> : <ToggleLeft size={12} className="shrink-0" />}
                          <span className="text-[8px] font-bold uppercase tracking-wider text-white">Feed</span>
                        </button>

                        {/* Delete Dish */}
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setDeleteConfirmId(item.id); }}
                          disabled={Boolean(deletingItemId)}
                          className="py-1 px-1 rounded-lg bg-rose-600/85 hover:bg-rose-600 active:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed backdrop-blur-md text-white border border-rose-400/20 transition-colors flex flex-col items-center justify-center gap-0.5"
                          title="Delete Dish"
                        >
                          <Trash2 size={11} className="shrink-0" />
                          <span className="text-[8px] font-bold uppercase tracking-wider text-slate-100">Delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] w-full max-w-2xl max-h-[calc(100dvh-2rem)] flex flex-col relative animate-slideUp shadow-2xl overflow-hidden">
            
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-3 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
              <div>
                <h2 className="text-xl font-bold text-slate-900 mb-0.5">
                  {editItem ? 'Edit Dish' : 'Add New Dish'}
                </h2>
                <p className="text-slate-400 text-xs">
                  {editItem ? 'Update dish details and availability.' : 'Add the dish details and choose where it can be ordered.'}
                </p>
              </div>
              <button 
                type="button" 
                onClick={resetModal} 
                className="text-slate-400 hover:text-slate-600 bg-slate-100 hover:bg-slate-200 p-2 rounded-full transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="px-5 sm:px-6 py-4 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden overscroll-contain flex-1 space-y-3 sm:text-sm">
                {errorMsg && (
                  <div className="bg-red-50 text-red-600 p-3.5 rounded-xl text-xs font-medium border border-red-200">
                    {errorMsg}
                  </div>
                )}

                {successMsg && (
                  <div className="bg-green-50 text-green-600 p-3.5 rounded-xl text-xs font-medium border border-green-200 flex items-center justify-between">
                    <span>{successMsg}</span>
                    <button type="button" onClick={() => setSuccessMsg('')} className="text-green-500 hover:text-green-700">
                      <X size={16} />
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
                  <div className="min-w-0">
                    <label className="block text-sm font-medium mb-1 text-slate-700">Dish Name</label>
                    <input
                      type="text" name="name" required value={formData.name} onChange={handleInputChange}
                      className="block w-full min-w-0 h-11 leading-5 py-2.5 px-3 border-2 border-slate-200 rounded-xl focus:outline-none focus:border-orange-500 transition-colors"
                      placeholder="e.g. Paneer Butter Masala"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-sm font-medium mb-1 text-slate-700">Description</label>
                    <textarea
                      name="description" required rows="2" value={formData.description} onChange={handleInputChange}
                      className="block w-full min-w-0 h-11 leading-5 py-2.5 px-3 border-2 border-slate-200 rounded-xl focus:outline-none focus:border-orange-500 transition-colors min-h-11 resize-y [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                      placeholder="Briefly describe the dish..."
                    ></textarea>
                  </div>

                  <div className="min-w-0">
                    <label className="block text-sm font-medium mb-1 text-slate-700">Price (₹)</label>
                    <input
                      type="number" name="price" min="1" required value={formData.price} onChange={handleInputChange}
                      className="block w-full min-w-0 h-11 leading-5 py-2.5 px-3 border-2 border-slate-200 rounded-xl focus:outline-none focus:border-orange-500 transition-colors"
                      placeholder="299"
                    />
                  </div>

                  <div className="min-w-0">
                    <label htmlFor="dish-category" className="block text-sm font-medium mb-1 text-slate-700">Category</label>
                    <div className="relative min-w-0">
                      <select
                        id="dish-category" title={formData.category_name} name="category_name" required value={formData.category_name} onChange={handleInputChange}
                        className="block w-full min-w-0 h-11 leading-5 py-2.5 pl-3 pr-10 appearance-none truncate border-2 border-slate-200 rounded-xl focus:outline-none focus:border-orange-500 transition-colors bg-white"
                      >
                        {categories.map(cat => (
                          <option key={cat.id} value={cat.name}>{cat.name}</option>
                        ))}
                      </select>
                      <ChevronDown aria-hidden="true" size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-500" />
                    </div>
                  </div>
                </div>

                {/* Food Type */}
                <div>
                  <label className="block text-sm font-medium mb-1 text-slate-700">Food Type</label>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" checked={formData.is_veg === true} onChange={() => setFormData(prev => ({ ...prev, is_veg: true }))} className="w-4 h-4 text-orange-500" />
                      <span className="font-medium text-slate-700">Vegetarian</span>
                      <div className="w-3 h-3 rounded-full bg-green-500"></div>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" checked={formData.is_veg === false} onChange={() => setFormData(prev => ({ ...prev, is_veg: false }))} className="w-4 h-4 text-orange-500" />
                      <span className="font-medium text-slate-700">Non-Vegetarian</span>
                      <div className="w-3 h-3 rounded-full bg-red-500"></div>
                    </label>
                  </div>
                </div>

                {/* Stock Availability */}
                {showMenuStock && (
                  <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                    <div>
                      <span className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                        Stock Availability
                      </span>
                      <p className="text-xs text-slate-500 mt-0.5">
                        When off, dish still shows in video reels but shows Out of Stock at checkout.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, is_in_stock: !prev.is_in_stock }))}
                      className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border font-bold text-xs transition-all shadow-sm shrink-0 ml-4 ${
                        formData.is_in_stock
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                          : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100'
                      }`}
                    >
                      {formData.is_in_stock ? (
                        <>
                          <ToggleRight size={20} className="text-emerald-600" />
                          <span>In Stock</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft size={20} className="text-rose-600" />
                          <span>Out of Stock</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Quantities / Varieties */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-sm font-medium text-slate-700">Quantities / Varieties <span className="text-slate-400 font-normal">(optional)</span></label>
                    <button
                      type="button"
                      onClick={addQuantityRow}
                      className="flex items-center gap-1 text-xs font-semibold text-orange-500 hover:text-orange-600 border border-orange-200 hover:border-orange-400 px-2.5 py-1 rounded-lg transition-colors"
                    >
                      <Plus size={13} /> Add
                    </button>
                  </div>
                  {quantities.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">e.g. Half / Full, Small / Medium / Large</p>
                  ) : (
                    <div className="space-y-2">
                      {quantities.map((q, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Name (e.g. Full)"
                            value={q.name}
                            onChange={e => updateQuantityRow(i, 'name', e.target.value)}
                            className="min-w-0 flex-1 py-2 px-3 border-2 border-slate-200 rounded-lg focus:outline-none focus:border-orange-500 transition-colors text-sm"
                          />
                          <input
                            type="number"
                            placeholder="Price (₹)"
                            min="0"
                            value={q.price}
                            onChange={e => updateQuantityRow(i, 'price', e.target.value)}
                            className="w-28 py-2 px-3 border-2 border-slate-200 rounded-lg focus:outline-none focus:border-orange-500 transition-colors text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => removeQuantityRow(i)}
                            className="p-1.5 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Linked Accompaniments / Add-ons */}
                {showLinkedAddons && (
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <label className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                          <Layers size={16} className="text-orange-500" />
                          Linked Accompaniments
                        </label>
                        {selectedAddonIds.length > 0 && (
                          <span className="bg-orange-100 text-orange-600 text-[11px] font-bold px-2 py-0.5 rounded-full">
                            {selectedAddonIds.length} selected
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          resetModal();
                          navigate('/partner/dashboard/addons');
                        }}
                        className="flex items-center gap-1 text-xs font-semibold text-orange-500 hover:text-orange-600 bg-white border border-orange-200 hover:border-orange-400 px-2.5 py-1 rounded-lg transition-colors shadow-sm"
                        title="Navigate to Accompaniments page to create or manage add-ons"
                      >
                        <Plus size={13} />
                        <span>Manage in Add-ons</span>
                        <ExternalLink size={11} className="text-orange-400 ml-0.5" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-500 mb-3">
                      Select accompaniments (e.g. Butter Roti, Naan, Rice, Raita) to offer when customers add this dish to cart.
                    </p>

                    {/* Addon Selector List */}
                    {partnerAddons.length === 0 ? (
                      <div className="text-center py-6 px-4 bg-white/70 rounded-xl border border-dashed border-slate-300 flex flex-col items-center justify-center">
                        <p className="text-xs text-slate-500 mb-3 font-medium">No accompaniments created yet.</p>
                        <button
                          type="button"
                          onClick={() => {
                            resetModal();
                            navigate('/partner/dashboard/addons');
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-bold transition-all shadow-sm shadow-orange-500/20"
                        >
                          <Plus size={14} /> Create your first accompaniment
                        </button>
                      </div>
                    ) : (
                      <div>
                        {partnerAddons.length > 4 && (
                          <div className="relative mb-2">
                            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
                            <input
                              type="text"
                              placeholder="Filter add-ons..."
                              value={addonSearchTerm}
                              onChange={e => setAddonSearchTerm(e.target.value)}
                              className="w-full pl-7 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-orange-500"
                            />
                          </div>
                        )}
                      
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                          {partnerAddons
                            .filter(a => a.name.toLowerCase().includes(addonSearchTerm.toLowerCase()))
                            .map((addon) => {
                              const isSelected = selectedAddonIds.includes(addon.id);
                              return (
                                <div
                                  key={addon.id}
                                  onClick={() => toggleAddonSelection(addon.id)}
                                  className={`flex items-center justify-between p-2 rounded-xl border cursor-pointer transition-all select-none ${
                                    isSelected
                                      ? 'bg-orange-50/60 border-orange-500 shadow-sm text-slate-900'
                                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 overflow-hidden">
                                    {/* Addon thumbnail */}
                                    <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                                      {addon.image_url ? (
                                        <img src={addon.image_url} alt={addon.name} className="w-full h-full object-cover" />
                                      ) : (
                                        <ImageIcon size={14} className="text-slate-300" />
                                      )}
                                    </div>

                                    <div className="overflow-hidden">
                                      <div className="flex items-center gap-1.5">
                                        <div className={`w-2.5 h-2.5 rounded-full flex items-center justify-center border shrink-0 ${
                                          addon.is_veg ? 'border-green-500' : 'border-red-500'
                                        }`}>
                                          <div className={`w-1 h-1 rounded-full ${addon.is_veg ? 'bg-green-500' : 'bg-red-500'}`} />
                                        </div>
                                        <span className="text-xs font-bold truncate">{addon.name}</span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0 ml-2">
                                    <span className="text-xs font-black text-slate-900">+₹{addon.price}</span>
                                    <div className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors ${
                                      isSelected
                                        ? 'bg-orange-500 border-orange-500 text-white'
                                        : 'border-slate-300 bg-white'
                                    }`}>
                                      {isSelected && <Check size={11} strokeWidth={3} />}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <fieldset className="min-w-0 space-y-2">
                  <legend className="text-sm font-semibold text-slate-800">Order Online availability</legend>
                  <p className="text-xs text-slate-500">Select the platforms where this dish is listed. Restaurant links are managed on the restaurant record.</p>
                  <div className="flex flex-wrap gap-4">
                    {[{ field: 'is_on_zomato', label: 'Zomato' }, { field: 'is_on_swiggy', label: 'Swiggy' }].map(({ field, label }) => (
                      <label key={field} className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                        <input type="checkbox" checked={formData[field]} onChange={event => setFormData(prev => ({ ...prev, [field]: event.target.checked }))} className="h-4 w-4 accent-orange-500" />
                        {label}
                      </label>
                    ))}
                  </div>
                  {adminRestaurantId && formData.is_on_swiggy && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                      <p className="mb-1 font-medium text-slate-700">Swiggy link preview</p>
                      {getSwiggyDishSearchUrl(swiggyRestaurantUrl, formData.name) ? (
                        <a href={getSwiggyDishSearchUrl(swiggyRestaurantUrl, formData.name)} target="_blank" rel="noopener noreferrer" className="break-all text-orange-600 underline underline-offset-2 hover:text-orange-700">
                          {getSwiggyDishSearchUrl(swiggyRestaurantUrl, formData.name)} <ExternalLink size={13} className="inline" />
                        </a>
                      ) : (
                        <p className="text-slate-500">Enter a dish name and save a valid Swiggy restaurant link to preview its search.</p>
                      )}
                    </div>
                  )}
                </fieldset>

                {/* Photo + Reel */}
                {showDishUploads && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-2 text-slate-700">
                        Dish Photo {!editItem && <span className="text-red-400">*</span>}
                        {editItem && <span className="text-slate-400 font-normal"> (replace)</span>}
                      </label>
                      <input type="file" id="dishImage" accept="image/*" onChange={handleImageChange} className="hidden" />
                      {imageFile ? (
                        <div className="flex items-center gap-2">
                          <div
                            className="relative w-14 h-14 overflow-hidden border-2 border-orange-300 bg-black flex-shrink-0 cursor-pointer"
                            style={{borderRadius: '10px'}}
                            onClick={() => setPreviewImageUrl(URL.createObjectURL(imageFile))}
                          >
                            <img src={URL.createObjectURL(imageFile)} alt="preview" className="absolute inset-0 w-full h-full object-cover" />
                          </div>
                          <div>
                            <p className="text-xs font-medium text-slate-700 line-clamp-1">{imageFile.name}</p>
                            <label htmlFor="dishImage" className="text-xs text-orange-500 cursor-pointer hover:underline">Tap to change</label>
                          </div>
                        </div>
                      ) : editItem?.image_url ? (
                        <div className="flex items-center gap-2">
                          <div
                            className="relative w-14 h-14 overflow-hidden border-2 border-green-300 flex-shrink-0 cursor-pointer"
                            style={{borderRadius: '10px'}}
                            onClick={() => setPreviewImageUrl(editItem.image_url)}
                          >
                            <img src={editItem.image_url} alt="existing" className="absolute inset-0 w-full h-full object-cover" />
                          </div>
                          <div>
                            <p className="text-xs font-medium text-green-700">Photo exists</p>
                            <label htmlFor="dishImage" className="text-xs text-green-500 cursor-pointer hover:underline">Tap to replace</label>
                          </div>
                        </div>
                      ) : (
                        <label htmlFor="dishImage" className="flex flex-col items-center justify-center w-full p-4 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer h-24 hover:bg-orange-50 hover:border-orange-400 transition-colors">
                          <ImageIcon className="text-slate-400 mb-1" size={22} />
                          <span className="text-sm font-semibold text-slate-500">Upload Photo</span>
                          <p className="text-xs text-slate-400 mt-0.5">JPG / PNG, Max 5MB</p>
                        </label>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="block text-sm font-medium text-slate-700">
                          Dish Reel {!editItem && <span className="text-red-400">*</span>}
                          {editItem && <span className="text-slate-400 font-normal"> (add more)</span>}
                        </label>
                        {(existingReels.length > 0 || videoFiles.length > 0) && (
                          <label htmlFor="dishVideo" className="cursor-pointer p-1 rounded-lg bg-blue-50 hover:bg-blue-100 transition-colors">
                            <Plus size={14} className="text-blue-500" />
                          </label>
                        )}
                      </div>

                      <input type="file" id="dishVideo" accept="video/mp4,video/quicktime" multiple onChange={handleVideoChange} className="hidden" />

                      {(existingReels.length > 0 || videoFiles.length > 0) ? (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {/* Saved reels */}
                          {existingReels.map((reel, index) => (
                            <div key={reel.id} className="flex w-24 shrink-0 flex-col gap-1">
                              <div className="relative aspect-square overflow-hidden rounded-lg bg-black">
                                <button
                                  type="button"
                                  aria-label={`Preview video ${index + 1}`}
                                  disabled={!reel.video_url?.trim()}
                                  onClick={() => setPreviewVideoUrl(reel.video_url)}
                                  className="absolute inset-0"
                                >
                                  <AdaptiveVideo src={reel.video_url} poster={reel.thumbnail_url || undefined} className="h-full w-full object-cover opacity-80" muted playsInline />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove video ${index + 1}`}
                                  onClick={() => {
                                    setDeletedReelIds(prev => [...prev, reel.id]);
                                    setExistingReels(prev => prev.filter(r => r.id !== reel.id));
                                  }}
                                  className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white hover:bg-red-500"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            </div>
                          ))}
                          {/* New reels */}
                          {videoFiles.map((file, idx) => (
                            <div key={idx} className="relative w-14 h-14 overflow-hidden border-2 border-blue-300 bg-black flex-shrink-0 cursor-pointer" style={{borderRadius: '10px'}} onClick={() => setPreviewVideoUrl(URL.createObjectURL(file))}>
                              <video src={URL.createObjectURL(file)} className="absolute inset-0 w-full h-full object-cover opacity-80" muted playsInline />
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); removeVideoFile(idx); }}
                                className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full p-0.5 hover:bg-red-500 transition-colors z-10"
                              >
                                <X size={10} />
                              </button>
                              <span className="absolute bottom-0.5 left-0.5 text-[9px] bg-blue-500 text-white font-bold px-1 rounded">new</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <label htmlFor="dishVideo" className="flex flex-col items-center justify-center w-full p-4 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer h-24 hover:bg-blue-50 hover:border-blue-400 transition-colors">
                          <Video className="text-slate-400 mb-1" size={22} />
                          <span className="text-sm font-semibold text-slate-500">Upload Reel</span>
                          <p className="text-xs text-slate-400 mt-0.5">MP4 / MOV, Max 50MB each</p>
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Fixed Footer */}
              <div className="px-5 sm:px-6 py-3 border-t border-slate-100 bg-slate-50 shrink-0 flex items-center gap-3">
                <button 
                  type="button" 
                  onClick={resetModal} 
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 transition-colors text-sm"
                >
                  Cancel
                </button>

                <button
                  type="submit" 
                  name="save" 
                  disabled={isSubmitting}
                  className="flex-1 py-3 px-4 rounded-xl font-bold text-white bg-orange-500 hover:bg-orange-600 transition-colors disabled:opacity-70 flex items-center justify-center gap-2 whitespace-nowrap text-sm shadow-lg shadow-orange-500/20"
                >
                  {isSubmitting ? (
                    <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>{uploadStage === 'uploading' ? `Uploading video ${uploadProgress}%` : uploadStage === 'processing' ? 'Preparing video…' : 'Saving...'}</>
                  ) : editItem ? 'Save Changes' : 'Save Dish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Image Preview Overlay */}
      {previewImageUrl && (
        <div className="fixed inset-0 bg-black/90 z-[200] flex items-center justify-center p-4" onClick={() => setPreviewImageUrl(null)}>
          <button className="absolute top-6 right-6 text-white/60 hover:text-white bg-white/10 p-2 rounded-full hover:bg-white/20 transition-colors">
            <X size={24} />
          </button>
          <img
            src={previewImageUrl}
            alt="preview"
            className="max-h-[80vh] max-w-full rounded-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Single-video preview */}
      {previewVideoUrl && (
        <div className="fixed inset-0 bg-black/90 z-[200] flex items-center justify-center p-4" onClick={() => setPreviewVideoUrl(null)}>
          <button className="absolute top-6 right-6 text-white/60 hover:text-white bg-white/10 p-2 rounded-full hover:bg-white/20 transition-colors">
            <X size={24} />
          </button>
          <AdaptiveVideo
            src={previewVideoUrl}
            className="max-h-[80vh] max-w-full rounded-2xl"
            controls
            autoPlay
            playsInline
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};

export default MenuManager;
